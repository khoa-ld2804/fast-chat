use std::collections::BTreeMap;
use std::path::Path;
use std::time::Duration;

use url::{Host, Url};

use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use tokio::net::TcpStream;

use super::tls::{TlsStream, read_http_response};
use super::types::{ProgressFn, UploadControl, UploadError};

/// Compose presigned headers for the PUT request.
pub(super) fn request_headers(headers: &BTreeMap<String, String>, host: &str, size: u64) -> String {
    let mut out = String::new();
    out.push_str(&format!("Host: {host}\r\n"));
    out.push_str(&format!("Content-Length: {size}\r\n"));
    out.push_str("Connection: close\r\n");
    for (name, value) in headers {
        let lower = name.to_ascii_lowercase();
        if matches!(
            lower.as_str(),
            "host" | "content-length" | "connection" | "transfer-encoding"
        ) {
            continue;
        }
        // Header injection guard: reject CR/LF in caller-supplied headers.
        if name.contains(['\r', '\n']) || value.contains(['\r', '\n']) {
            continue;
        }
        out.push_str(name);
        out.push_str(": ");
        out.push_str(value);
        out.push_str("\r\n");
    }
    out.push_str("\r\n");
    out
}

/// Validated upload endpoint derived from a presigned URL.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct UploadEndpoint {
    pub(super) tls: bool,
    pub(super) host: String,
    pub(super) port: u16,
    pub(super) host_header: String,
    pub(super) path_and_query: String,
    pub(super) connect_host: String,
}

pub(super) fn validate_upload_endpoint(raw: &str) -> Result<UploadEndpoint, UploadError> {
    let url = Url::parse(raw).map_err(|e| UploadError::Protocol(e.to_string()))?;
    if !url.username().is_empty() || url.password().is_some() {
        return Err(UploadError::Protocol(
            "upload URL must not embed credentials".into(),
        ));
    }
    let scheme = url.scheme();
    let (tls, default_port) = match scheme {
        "https" => (true, 443),
        "http" => (false, 80),
        other => {
            return Err(UploadError::UnsupportedScheme(format!(
                "{other}:// (only https://, or http:// on loopback for development, is supported)"
            )));
        }
    };
    let host = url
        .host_str()
        .filter(|h| !h.is_empty())
        .ok_or_else(|| UploadError::Protocol("upload URL missing host".into()))?
        .to_owned();
    if host.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err(UploadError::Protocol("upload URL host invalid".into()));
    }
    if !tls {
        let loopback = match url.host() {
            Some(Host::Domain(domain)) => domain.eq_ignore_ascii_case("localhost"),
            Some(Host::Ipv4(ip)) => ip.is_loopback(),
            Some(Host::Ipv6(ip)) => ip.is_loopback(),
            None => false,
        };
        if !loopback {
            return Err(UploadError::UnsupportedScheme(
                "http:// is only allowed for loopback development hosts".into(),
            ));
        }
    }
    let port = url.port().unwrap_or(default_port);
    let header_host = if matches!(url.host(), Some(Host::Ipv6(_))) {
        format!("[{host}]")
    } else {
        host.clone()
    };
    let host_header = if url.port().is_some() {
        format!("{header_host}:{port}")
    } else {
        header_host
    };
    if url.fragment().is_some() {
        return Err(UploadError::Protocol(
            "upload URL must not contain a fragment".into(),
        ));
    }
    let connect_host = match url.host() {
        Some(Host::Ipv6(ip)) => ip.to_string(),
        _ => host.clone(),
    };
    let path = url.path();
    if path.is_empty() || !path.starts_with('/') {
        return Err(UploadError::Protocol("upload URL path invalid".into()));
    }
    let path_and_query = format!(
        "{}{}",
        path,
        url.query().map(|q| format!("?{q}")).unwrap_or_default()
    );
    if path_and_query.chars().any(|c| c.is_control() || c == ' ') {
        return Err(UploadError::Protocol(
            "upload URL path contains control characters".into(),
        ));
    }
    Ok(UploadEndpoint {
        tls,
        host,
        port,
        host_header,
        path_and_query,
        connect_host,
    })
}

pub(super) trait HttpStream: AsyncRead + AsyncWrite + Unpin + Send {}
impl<T: AsyncRead + AsyncWrite + Unpin + Send> HttpStream for T {}

const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const WRITE_TIMEOUT: Duration = Duration::from_secs(30);
const RESPONSE_TIMEOUT: Duration = Duration::from_secs(30);

/// Real streaming HTTP/1.1 PUT to a presigned RustFS/S3 URL.
///
/// * streams the file in 64 KiB chunks and reports `(sent, total)` progress,
/// * resolves with [`UploadError::Canceled`] promptly when `control` fires,
/// * supports `https://` (rustls + webpki roots) and loopback `http://` only,
/// * rejects non-PUT methods and credentials/unsafe URL shapes.
pub async fn put_upload(
    upload_url: &str,
    method: &str,
    headers: &BTreeMap<String, String>,
    path: &Path,
    expected_size: u64,
    control: &UploadControl,
    progress: Option<ProgressFn<'_>>,
) -> Result<(), UploadError> {
    let method = method.trim().to_ascii_uppercase();
    if method.is_empty() {
        // CreateUploadResponse.method is "PUT"; empty means default PUT.
    } else if method != "PUT" {
        return Err(UploadError::Protocol(format!(
            "unsupported presigned method {method}"
        )));
    }
    let endpoint = validate_upload_endpoint(upload_url)?;

    tokio::select! {
        biased;
        _ = control.wait_cancelled() => Err(UploadError::Canceled),
        result = put_upload_transport(
            &endpoint,
            headers,
            path,
            expected_size,
            control,
            progress,
        ) => result,
    }
}

async fn put_upload_transport(
    endpoint: &UploadEndpoint,
    headers: &BTreeMap<String, String>,
    path: &Path,
    expected_size: u64,
    control: &UploadControl,
    progress: Option<ProgressFn<'_>>,
) -> Result<(), UploadError> {
    let tcp = tokio::time::timeout(
        CONNECT_TIMEOUT,
        TcpStream::connect((endpoint.connect_host.as_str(), endpoint.port)),
    )
    .await
    .map_err(|_| UploadError::Io("upload connect timed out".into()))?
    .map_err(|e| UploadError::Io(e.to_string()))?;
    let stream: Box<dyn HttpStream> = if endpoint.tls {
        Box::new(TlsStream::new(tcp, &endpoint.host)?)
    } else {
        Box::new(tcp)
    };
    put_upload_inner(
        stream,
        &endpoint.host_header,
        &endpoint.path_and_query,
        headers,
        path,
        expected_size,
        control,
        progress,
    )
    .await
}

#[allow(clippy::too_many_arguments)]
async fn put_upload_inner(
    mut stream: Box<dyn HttpStream>,
    host_header: &str,
    path_and_query: &str,
    headers: &BTreeMap<String, String>,
    path: &Path,
    expected_size: u64,
    control: &UploadControl,
    mut progress: Option<ProgressFn<'_>>,
) -> Result<(), UploadError> {
    let mut file = tokio::fs::File::open(path)
        .await
        .map_err(|e| UploadError::Io(e.to_string()))?;
    let meta = file
        .metadata()
        .await
        .map_err(|e| UploadError::Io(e.to_string()))?;
    if meta.len() != expected_size {
        return Err(UploadError::Io(format!(
            "file size changed (expected {expected_size}, got {})",
            meta.len()
        )));
    }
    let total = expected_size;
    let head = format!(
        "PUT {path_and_query} HTTP/1.1\r\n{}",
        request_headers(headers, host_header, total)
    );
    tokio::time::timeout(WRITE_TIMEOUT, stream.write_all(head.as_bytes()))
        .await
        .map_err(|_| UploadError::Io("upload request write timed out".into()))?
        .map_err(|e| UploadError::Io(e.to_string()))?;

    let mut buf = vec![0u8; 64 * 1024];
    let mut sent = 0u64;
    if let Some(cb) = progress.as_deref_mut() {
        cb(0, total);
    }
    loop {
        let n = file
            .read(&mut buf)
            .await
            .map_err(|e| UploadError::Io(e.to_string()))?;
        if n == 0 {
            break;
        }
        tokio::time::timeout(WRITE_TIMEOUT, stream.write_all(&buf[..n]))
            .await
            .map_err(|_| UploadError::Io("upload body write timed out".into()))?
            .map_err(|e| UploadError::Io(e.to_string()))?;
        sent += n as u64;
        if sent > total {
            return Err(UploadError::Io("file grew during upload".into()));
        }
        if let Some(cb) = progress.as_deref_mut() {
            cb(sent, total);
        }
    }
    if sent != total {
        return Err(UploadError::Io(format!(
            "file shrank during upload (expected {total}, sent {sent})"
        )));
    }
    tokio::time::timeout(WRITE_TIMEOUT, stream.flush())
        .await
        .map_err(|_| UploadError::Io("upload flush timed out".into()))?
        .map_err(|e| UploadError::Io(e.to_string()))?;

    tokio::time::timeout(RESPONSE_TIMEOUT, read_http_response(&mut *stream, control))
        .await
        .map_err(|_| UploadError::Io("upload response timed out".into()))?
}
