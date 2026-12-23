use super::transport::validate_upload_endpoint;
use super::*;
use crate::limits::MAX_UPLOAD_BYTES;
use chat_core::proto;
use std::collections::BTreeMap;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

fn png_meta() -> (&'static str, &'static str, u64) {
    ("design.png", "image/png", 128)
}

#[test]
fn upload_state_machine_happy_path_and_retry() {
    let (name, ct, size) = png_meta();
    let mut item = UploadItem::new("u1", "r1", "/tmp/design.png", name, Some(ct), size).unwrap();
    assert_eq!(item.stage, UploadStage::Pending);
    assert!(item.start());
    assert_eq!(item.stage, UploadStage::Uploading);
    assert_eq!(item.attempts, 1);
    // Second start while active is rejected.
    assert!(!item.start());

    let mut headers = BTreeMap::new();
    headers.insert("Content-Type".into(), "image/png".into());
    assert!(item.set_presigned("a1", "http://127.0.0.1:59000/p", "PUT", headers.clone(), 0));
    item.set_progress(64);
    assert!((item.progress() - 0.5).abs() < f32::EPSILON);
    // Server rejection at CompleteUpload is retryable for 503.
    assert!(item.put_complete());
    assert_eq!(item.stage, UploadStage::Completing);
    assert!(item.complete(proto::Attachment {
        id: "a1".into(),
        filename: name.into(),
        content_type: ct.into(),
        size,
        status: proto::AttachmentStatus::Ready as i32,
        download_url: "http://127.0.0.1:59000/get".into(),
        ..Default::default()
    }));
    assert_eq!(item.stage, UploadStage::Ready);
    assert_eq!(item.progress(), 1.0);
    assert!(
        item.attachment
            .as_ref()
            .unwrap()
            .download_url
            .starts_with("http")
    );

    // Failure + retry.
    let mut failed = UploadItem::new(
        "u2",
        "r1",
        "/tmp/a.pdf",
        "a.pdf",
        Some("application/pdf"),
        10,
    )
    .unwrap();
    assert!(failed.start());
    failed.fail("upload_http_503", "service unavailable", true);
    assert_eq!(failed.stage, UploadStage::Failed);
    assert!(failed.can_retry());
    assert!(failed.start());
    assert_eq!(failed.attempts, 2);
    assert_eq!(failed.uploaded_bytes, 0);
    assert_eq!(failed.stage, UploadStage::Uploading);
    assert!(!failed.set_presigned("", "", "PUT", BTreeMap::new(), 0) == false);
    failed.fail("invalid_content_type", "nope", false);
    assert!(!failed.can_retry());
    assert!(!failed.start());
}

#[test]
fn upload_cancel_and_invalid_metadata() {
    let mut item =
        UploadItem::new("u1", "r1", "/tmp/a.png", "a.png", Some("image/png"), 10).unwrap();
    assert!(item.start());
    item.set_progress(5);
    item.cancel();
    assert_eq!(item.stage, UploadStage::Canceled);
    assert!(item.can_retry());
    assert_eq!(item.progress(), 0.0); // canceled is not Ready and stage isn't Uploading
    assert!(item.start());
    assert_eq!(item.stage, UploadStage::Uploading);
    assert_eq!(item.attempts, 2);

    assert_eq!(
        UploadItem::new("u", "r", "/tmp/a.png", "a.png", Some("image/png"), 0).unwrap_err(),
        "attachment_empty"
    );
    assert_eq!(
        UploadItem::new(
            "u",
            "r",
            "/tmp/a.png",
            "a.png",
            Some("image/png"),
            MAX_UPLOAD_BYTES + 1
        )
        .unwrap_err(),
        "attachment_too_large"
    );
    assert_eq!(
        UploadItem::new("u", "r", "/tmp/a.svg", "a.svg", Some("image/svg+xml"), 1).unwrap_err(),
        "invalid_content_type"
    );
    // Unknown non-empty type is passed through normalized, then rejected.
    assert_eq!(
        UploadItem::new(
            "u",
            "r",
            "/tmp/a.xyz",
            "a.xyz",
            Some("application/x-weird"),
            1
        )
        .unwrap_err(),
        "invalid_content_type"
    );
    // Empty type normalizes to octet-stream, which IS allowed.
    let mut item = UploadItem::new("u", "r", "/tmp/a.bin", "a.bin", Some(""), 1).unwrap();
    assert_eq!(item.content_type, "application/octet-stream");
    assert!(item.start());
    assert_eq!(item.error, None);
}

#[test]
fn error_retryability() {
    assert!(
        UploadError::Http {
            status: 503,
            body: String::new()
        }
        .retryable()
    );
    assert!(
        UploadError::Http {
            status: 429,
            body: String::new()
        }
        .retryable()
    );
    assert!(
        !UploadError::Http {
            status: 403,
            body: String::new()
        }
        .retryable()
    );
    assert!(UploadError::Io("x".into()).retryable());
    assert!(!UploadError::Canceled.retryable());
    assert_eq!(
        UploadError::Invalid("invalid_filename").code(),
        "invalid_filename"
    );
    assert_eq!(
        UploadError::Http {
            status: 500,
            body: String::new()
        }
        .code(),
        "upload_http_500"
    );
}

#[tokio::test]
async fn put_upload_streams_to_local_http_server() {
    let dir = std::env::temp_dir().join(format!("chat-messaging-upload-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("payload.bin");
    let payload: Vec<u8> = (0..200_000u32).map(|i| (i % 251) as u8).collect();
    std::fs::write(&path, &payload).unwrap();

    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let server = tokio::spawn(async move {
        let (mut sock, _) = listener.accept().await.unwrap();
        let mut raw = Vec::new();
        let mut buf = [0u8; 4096];
        let header_end;
        loop {
            let n = sock.read(&mut buf).await.unwrap();
            raw.extend_from_slice(&buf[..n]);
            if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
                header_end = pos + 4;
                break;
            }
        }
        let head = String::from_utf8_lossy(&raw[..header_end]).to_string();
        let mut body = raw[header_end..].to_vec();
        while body.len() < 200_000 {
            let n = sock.read(&mut buf).await.unwrap();
            assert!(n > 0);
            body.extend_from_slice(&buf[..n]);
        }
        sock.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
            .await
            .unwrap();
        (head, body)
    });

    let mut headers = BTreeMap::new();
    headers.insert("Content-Type".into(), "application/octet-stream".into());
    let control = UploadControl::new();
    let mut progress_points = Vec::new();
    let mut progress = |sent: u64, total: u64| {
        assert_eq!(total, 200_000);
        progress_points.push(sent);
    };
    let url = format!("http://{addr}/bucket/key?X-Amz-Signature=abc");
    put_upload(
        &url,
        "PUT",
        &headers,
        &path,
        200_000,
        &control,
        Some(&mut progress),
    )
    .await
    .unwrap();

    let (head, body) = server.await.unwrap();
    assert!(head.starts_with("PUT /bucket/key?X-Amz-Signature=abc HTTP/1.1\r\n"));
    assert!(head.contains("Content-Type: application/octet-stream\r\n"));
    assert!(head.contains("Content-Length: 200000\r\n"));
    assert_eq!(body, payload);
    assert_eq!(*progress_points.first().unwrap(), 0);
    assert_eq!(*progress_points.last().unwrap(), 200_000);
    assert!(progress_points.len() > 2);

    // HTTP error surfaces status + body.
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        let (mut sock, _) = listener.accept().await.unwrap();
        let mut raw = Vec::new();
        let mut buf = [0u8; 4096];
        let header_end;
        loop {
            let n = sock.read(&mut buf).await.unwrap();
            raw.extend_from_slice(&buf[..n]);
            if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
                header_end = pos + 4;
                break;
            }
        }
        while raw.len() < header_end + 200_000 {
            let n = sock.read(&mut buf).await.unwrap();
            assert!(n > 0);
            raw.extend_from_slice(&buf[..n]);
        }
        let _ = sock
                .write_all(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 9\r\nConnection: close\r\n\r\ndenied!!!")
                .await;
    });
    let err = put_upload(
        &format!("http://{addr}/k"),
        "PUT",
        &headers,
        &path,
        200_000,
        &UploadControl::new(),
        None,
    )
    .await
    .unwrap_err();
    assert!(matches!(err, UploadError::Http { status: 403, .. }));
    assert!(!err.retryable());

    // Cancel resolves promptly.
    let control = UploadControl::new();
    control.cancel();
    let err = put_upload(
        &format!("http://{addr}/k"),
        "PUT",
        &headers,
        &path,
        200_000,
        &control,
        None,
    )
    .await
    .unwrap_err();
    assert_eq!(err, UploadError::Canceled);

    // Security: plaintext HTTP outside loopback is rejected, credentials
    // and non-http(s) schemes fail fast; HTTPS presigned endpoints and
    // loopback dev URLs validate.
    let err = put_upload(
        "http://example.com/k",
        "PUT",
        &headers,
        &path,
        200_000,
        &UploadControl::new(),
        None,
    )
    .await
    .unwrap_err();
    assert!(matches!(err, UploadError::UnsupportedScheme(_)));
    let err = put_upload(
        "ftp://example.com/k",
        "PUT",
        &headers,
        &path,
        200_000,
        &UploadControl::new(),
        None,
    )
    .await
    .unwrap_err();
    assert!(matches!(err, UploadError::UnsupportedScheme(_)));
    let err = put_upload(
        "https://user:pass@example.com/k",
        "PUT",
        &headers,
        &path,
        200_000,
        &UploadControl::new(),
        None,
    )
    .await
    .unwrap_err();
    assert!(matches!(err, UploadError::Protocol(_)));
    let https =
        validate_upload_endpoint("https://s3.example.com/bucket/key?X-Amz-Signature=abc").unwrap();
    assert!(https.tls);
    assert_eq!(https.host, "s3.example.com");
    assert_eq!(https.port, 443);
    assert_eq!(https.host_header, "s3.example.com");
    let local = validate_upload_endpoint("http://localhost:59000/b/k").unwrap();
    assert!(!local.tls);
    assert_eq!(local.port, 59000);
    assert_eq!(local.host_header, "localhost:59000");
    let v6 = validate_upload_endpoint("http://[::1]:59000/b/k").unwrap();
    assert_eq!(v6.connect_host, "::1");

    let _ = std::fs::remove_dir_all(&dir);
}
