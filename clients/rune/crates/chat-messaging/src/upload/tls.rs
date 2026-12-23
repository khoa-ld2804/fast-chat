use std::io::{self, Read as _, Write as _};
use std::pin::Pin;
use std::sync::{Arc, OnceLock};
use std::task::{Context, Poll};

use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, ReadBuf};
use tokio::net::TcpStream;

use super::transport::HttpStream;
use super::types::{UploadControl, UploadError};

pub(super) fn tls_client_config() -> Arc<rustls::ClientConfig> {
    static CONFIG: OnceLock<Arc<rustls::ClientConfig>> = OnceLock::new();
    CONFIG
        .get_or_init(|| {
            #[allow(deprecated)]
            let provider = Arc::new(rustls::crypto::ring::default_provider());
            let roots = rustls::RootCertStore {
                roots: webpki_roots::TLS_SERVER_ROOTS.to_vec(),
            };
            let config = rustls::ClientConfig::builder_with_provider(provider)
                .with_safe_default_protocol_versions()
                .expect("ring provider supports TLS 1.2/1.3")
                .with_root_certificates(roots)
                .with_no_client_auth();
            Arc::new(config)
        })
        .clone()
}

/// Adapter lending a non-blocking `tokio::net::TcpStream` to rustls' sync
/// `Read`/`Write` TLS record hooks.
struct SyncTcp<'a>(&'a TcpStream);

impl std::io::Read for SyncTcp<'_> {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        self.0.try_read(buf)
    }
}

impl std::io::Write for SyncTcp<'_> {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        self.0.try_write(buf)
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

/// Async stream over a TCP socket driven by a rustls `ClientConnection`.
pub(super) struct TlsStream {
    tcp: TcpStream,
    conn: rustls::ClientConnection,
    raw_eof: bool,
}

impl TlsStream {
    pub(super) fn new(tcp: TcpStream, host: &str) -> Result<Self, UploadError> {
        let server_name = rustls::pki_types::ServerName::try_from(host.to_owned())
            .map_err(|e| UploadError::Protocol(format!("invalid TLS server name: {e}")))?;
        let conn = rustls::ClientConnection::new(tls_client_config(), server_name)
            .map_err(|e| UploadError::Protocol(format!("TLS setup failed: {e}")))?;
        Ok(Self {
            tcp,
            conn,
            raw_eof: false,
        })
    }

    /// Push queued TLS records to the socket; `Ready(Ok(()))` when drained.
    fn poll_drain_tls(&mut self, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        loop {
            if !self.conn.wants_write() {
                return Poll::Ready(Ok(()));
            }
            match self.conn.write_tls(&mut SyncTcp(&self.tcp)) {
                Ok(0) => return Poll::Ready(Ok(())),
                Ok(_) => continue,
                Err(e) if e.kind() == io::ErrorKind::WouldBlock => {
                    return match self.tcp.poll_write_ready(cx) {
                        Poll::Ready(Ok(())) => continue,
                        Poll::Ready(Err(e)) => Poll::Ready(Err(e)),
                        Poll::Pending => Poll::Pending,
                    };
                }
                Err(e) => return Poll::Ready(Err(e)),
            }
        }
    }

    /// Pull ciphertext from the socket into rustls; `Ready` when socket EOF
    /// or a batch of records was processed, `Pending` when more bytes are
    /// needed (read interest registered).
    fn poll_feed_tls(&mut self, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        if self.raw_eof {
            return Poll::Ready(Ok(()));
        }
        match self.conn.read_tls(&mut SyncTcp(&self.tcp)) {
            Ok(0) => {
                self.raw_eof = true;
                self.conn
                    .process_new_packets()
                    .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))?;
                return Poll::Ready(Ok(()));
            }
            Ok(_) => {
                self.conn
                    .process_new_packets()
                    .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))?;
                return Poll::Ready(Ok(()));
            }
            Err(e) if e.kind() == io::ErrorKind::WouldBlock => match self.tcp.poll_read_ready(cx) {
                Poll::Ready(Ok(())) => cx.waker().wake_by_ref(),
                Poll::Ready(Err(e)) => return Poll::Ready(Err(e)),
                Poll::Pending => {}
            },
            Err(e) => return Poll::Ready(Err(e)),
        }
        Poll::Pending
    }
}

impl AsyncRead for TlsStream {
    fn poll_read(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &mut ReadBuf<'_>,
    ) -> Poll<io::Result<()>> {
        if buf.remaining() == 0 {
            return Poll::Ready(Ok(()));
        }
        loop {
            // Always give rustls a chance to flush handshake/alert records
            // before waiting for peer bytes.
            let _ = self.poll_drain_tls(cx);
            match self.conn.reader().read(buf.initialize_unfilled()) {
                Ok(n) if n > 0 => {
                    buf.advance(n);
                    return Poll::Ready(Ok(()));
                }
                Ok(_) => {
                    // Clean close_notify or clean EOF at record boundary.
                    return Poll::Ready(Ok(()));
                }
                Err(e) if e.kind() == io::ErrorKind::WouldBlock => {}
                Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => {
                    return Poll::Ready(Ok(()));
                }
                Err(e) => return Poll::Ready(Err(e)),
            }
            match self.poll_feed_tls(cx) {
                Poll::Ready(Ok(())) => {
                    if self.raw_eof {
                        // Peer closed: return remaining plaintext if any,
                        // otherwise surface EOF to the HTTP response reader.
                        match self.conn.reader().read(buf.initialize_unfilled()) {
                            Ok(n) => {
                                buf.advance(n);
                                return Poll::Ready(Ok(()));
                            }
                            Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => {
                                return Poll::Ready(Ok(()));
                            }
                            Err(e) if e.kind() == io::ErrorKind::WouldBlock => {
                                return Poll::Ready(Ok(()));
                            }
                            Err(e) => return Poll::Ready(Err(e)),
                        }
                    }
                    continue;
                }
                Poll::Ready(Err(e)) => return Poll::Ready(Err(e)),
                Poll::Pending => return Poll::Pending,
            }
        }
    }
}

impl AsyncWrite for TlsStream {
    fn poll_write(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &[u8],
    ) -> Poll<io::Result<usize>> {
        loop {
            match self.conn.writer().write(buf) {
                Ok(0) => {
                    // Buffers full during/after handshake: flush records and
                    // pull handshake data if the TLS layer is still waiting.
                    match self.poll_drain_tls(cx) {
                        Poll::Ready(Ok(())) => {}
                        Poll::Ready(Err(e)) => return Poll::Ready(Err(e)),
                        Poll::Pending => return Poll::Pending,
                    }
                    if self.conn.is_handshaking() {
                        match self.poll_feed_tls(cx) {
                            Poll::Ready(Ok(())) => {
                                if self.raw_eof {
                                    return Poll::Ready(Err(io::Error::new(
                                        io::ErrorKind::UnexpectedEof,
                                        "TLS peer closed during handshake",
                                    )));
                                }
                            }
                            Poll::Ready(Err(e)) => return Poll::Ready(Err(e)),
                            Poll::Pending => return Poll::Pending,
                        }
                    } else {
                        match self.poll_drain_tls(cx) {
                            Poll::Ready(Ok(())) => {}
                            Poll::Ready(Err(e)) => return Poll::Ready(Err(e)),
                            Poll::Pending => return Poll::Pending,
                        }
                    }
                }
                Ok(n) => {
                    let _ = self.poll_drain_tls(cx);
                    return Poll::Ready(Ok(n));
                }
                Err(e) if e.kind() == io::ErrorKind::WouldBlock => match self.poll_drain_tls(cx) {
                    Poll::Ready(Ok(())) => continue,
                    Poll::Ready(Err(e)) => return Poll::Ready(Err(e)),
                    Poll::Pending => return Poll::Pending,
                },
                Err(e) => return Poll::Ready(Err(e)),
            }
        }
    }

    fn poll_flush(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        self.poll_drain_tls(cx)
    }

    fn poll_shutdown(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        self.conn.send_close_notify();
        match self.poll_drain_tls(cx) {
            Poll::Ready(Ok(())) => {}
            Poll::Ready(Err(e)) => return Poll::Ready(Err(e)),
            Poll::Pending => return Poll::Pending,
        }
        Pin::new(&mut self.tcp).poll_shutdown(cx)
    }
}

pub(super) async fn read_http_response(
    stream: &mut dyn HttpStream,
    control: &UploadControl,
) -> Result<(), UploadError> {
    let mut raw = Vec::with_capacity(1024);
    let mut buf = [0u8; 1024];
    // Read status line + headers first.
    let header_end = loop {
        if raw.len() > 64 * 1024 {
            return Err(UploadError::Protocol("response headers too large".into()));
        }
        if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
            break pos + 4;
        }
        if control.is_cancelled() {
            return Err(UploadError::Canceled);
        }
        let n = stream
            .read(&mut buf)
            .await
            .map_err(|e| UploadError::Io(e.to_string()))?;
        if n == 0 {
            return Err(UploadError::Io("connection closed before response".into()));
        }
        raw.extend_from_slice(&buf[..n]);
    };
    let head = String::from_utf8_lossy(&raw[..header_end]).into_owned();
    let status_line = head.lines().next().unwrap_or("");
    let status: u16 = status_line
        .split_whitespace()
        .nth(1)
        .and_then(|s| s.parse().ok())
        .ok_or_else(|| UploadError::Protocol(format!("malformed status line: {status_line}")))?;
    // Drain a small error body (best effort, capped).
    let mut body = raw[header_end..].to_vec();
    while body.len() < 2048 {
        match stream.read(&mut buf).await {
            Ok(0) => break,
            Ok(n) => body.extend_from_slice(&buf[..n]),
            Err(_) => break,
        }
    }
    if (200..300).contains(&status) {
        return Ok(());
    }
    let body_text = String::from_utf8_lossy(&body[..body.len().min(512)])
        .trim()
        .to_owned();
    Err(UploadError::Http {
        status,
        body: body_text,
    })
}
