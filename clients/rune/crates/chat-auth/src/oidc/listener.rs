use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, mpsc};
use std::time::Duration;

use crate::constants::OIDC_LOOPBACK_PATH;
use crate::error::{AuthError, AuthErrorReason};

use super::callback::OidcCallback;
use super::parse::{callback_from_pairs, parse_strict_pairs};

/// Ephemeral `127.0.0.1:<port>` HTTP listener for one native OIDC callback.
///
/// Redirect URI is `http://127.0.0.1:<port>/callback?state=<nonce>`. The
/// listener requires `GET`, exact `Host: 127.0.0.1:<port>`, a matching state
/// nonce and serves only fixed HTML pages.
pub struct CallbackListener {
    listener: TcpListener,
    path: String,
    port: u16,
    state: String,
    cancelled: Arc<AtomicBool>,
    pub redirect_uri: String,
}

/// Thread-safe cancellation handle for a waiting loopback listener.
#[derive(Clone)]
pub struct CallbackCancel {
    addr: SocketAddr,
    cancelled: Arc<AtomicBool>,
}

impl CallbackCancel {
    /// Interrupt a blocking [`CallbackListener::wait`] promptly.
    pub fn cancel(&self) {
        self.cancelled.store(true, Ordering::SeqCst);
        let _ = TcpStream::connect(self.addr);
    }
}

impl CallbackListener {
    pub fn bind(path: &str) -> Result<Self, AuthError> {
        let path = if path.starts_with('/') {
            path.to_owned()
        } else {
            format!("/{path}")
        };
        if path != OIDC_LOOPBACK_PATH {
            return Err(AuthError::new(AuthErrorReason::InvalidRequest)
                .with_message("loopback callback path must be /callback"));
        }
        let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|e| {
            AuthError::new(AuthErrorReason::Unavailable)
                .with_message(format!("loopback bind failed: {e}"))
        })?;
        let addr = listener.local_addr().map_err(|e| {
            AuthError::new(AuthErrorReason::Unavailable)
                .with_message(format!("loopback addr failed: {e}"))
        })?;
        let port = addr.port();
        let state = uuid::Uuid::new_v4().simple().to_string();
        let redirect_uri = format!("http://127.0.0.1:{port}{path}?state={state}");
        Ok(Self {
            listener,
            path,
            port,
            state,
            cancelled: Arc::new(AtomicBool::new(false)),
            redirect_uri,
        })
    }

    pub fn bind_default() -> Result<Self, AuthError> {
        Self::bind(OIDC_LOOPBACK_PATH)
    }

    /// The state nonce bound to this listener's redirect URI.
    pub fn state_nonce(&self) -> &str {
        &self.state
    }

    /// A cancellation handle that wakes a blocking `wait`.
    pub fn cancel_handle(&self) -> Result<CallbackCancel, AuthError> {
        let addr = self.listener.local_addr().map_err(|e| {
            AuthError::new(AuthErrorReason::Unavailable)
                .with_message(format!("loopback addr failed: {e}"))
        })?;
        Ok(CallbackCancel {
            addr,
            cancelled: self.cancelled.clone(),
        })
    }

    /// Non-blocking poll used by the controller UI loop. Returns `Ok(None)`
    /// when no complete callback has arrived yet.
    pub fn poll_callback(&self) -> Result<Option<OidcCallback>, AuthError> {
        let _ = self.listener.set_nonblocking(true);
        loop {
            match self.listener.accept() {
                Ok((stream, _)) => {
                    if let Some(outcome) = self.handle_connection(stream) {
                        return outcome;
                    }
                }
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => return Ok(None),
                Err(e) => {
                    return Err(AuthError::new(AuthErrorReason::OidcFailed)
                        .with_message(format!("loopback accept failed: {e}")));
                }
            }
        }
    }

    /// Wait for the first matching callback request (blocking accept; woken
    /// promptly by [`CallbackCancel::cancel`]).
    pub fn wait(self, timeout: Duration) -> Result<OidcCallback, AuthError> {
        self.cancelled.store(false, Ordering::SeqCst);
        let _ = self.listener.set_nonblocking(false);
        let listener = self.listener;
        let path = self.path;
        let port = self.port;
        let state = self.state;
        let (tx, rx) = mpsc::channel::<Result<OidcCallback, AuthError>>();
        let thread_cancel = self.cancelled.clone();
        let handle = std::thread::spawn(move || {
            while !thread_cancel.load(Ordering::SeqCst) {
                match listener.accept() {
                    Ok((stream, _)) => {
                        let Some(outcome) = handle_connection_on(stream, &path, port, &state)
                        else {
                            continue;
                        };
                        let _ = tx.send(outcome.and_then(|opt| {
                            opt.ok_or_else(|| AuthError::new(AuthErrorReason::OidcFailed))
                        }));
                        return;
                    }
                    Err(_) => {
                        if thread_cancel.load(Ordering::SeqCst) {
                            return;
                        }
                        let _ = tx.send(Err(AuthError::new(AuthErrorReason::OidcFailed)));
                        return;
                    }
                }
            }
            let _ = tx.send(Err(AuthError::new(AuthErrorReason::OidcFailed)
                .with_message("callback listener cancelled")));
        });
        let timeout_handle = CallbackCancel {
            addr: std::net::SocketAddr::from(([127, 0, 0, 1], port)),
            cancelled: self.cancelled.clone(),
        };
        let outcome = rx.recv_timeout(timeout).unwrap_or_else(|_| {
            timeout_handle.cancel();
            Err(AuthError::new(AuthErrorReason::OidcFailed)
                .with_message("timed out waiting for browser callback"))
        });
        // Wake/join the accept thread on timeout or already-delivered result.
        timeout_handle.cancel();
        let _ = handle.join();
        outcome
    }

    fn handle_connection(
        &self,
        stream: TcpStream,
    ) -> Option<Result<Option<OidcCallback>, AuthError>> {
        handle_connection_on(stream, &self.path, self.port, &self.state)
    }
}

fn handle_connection_on(
    mut stream: TcpStream,
    path: &str,
    port: u16,
    state_nonce: &str,
) -> Option<Result<Option<OidcCallback>, AuthError>> {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(2)));
    let mut buf = [0u8; 8192];
    let n = match stream.read(&mut buf) {
        Ok(n) if n > 0 => n,
        _ => return None,
    };
    let request = String::from_utf8_lossy(&buf[..n]);
    let mut lines = request.split("\r\n");
    let request_line = lines.next().unwrap_or("");
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let target = parts.next().unwrap_or("");
    let version = parts.next().unwrap_or("");
    if method != "GET" || !version.starts_with("HTTP/1.") || target.is_empty() {
        write_http(
            &mut stream,
            "405 Method Not Allowed",
            "<!doctype html><meta charset=utf-8><title>Fast Chat</title><p>Method not allowed.</p>",
        );
        return None;
    }
    let expected_host = format!("127.0.0.1:{port}");
    let mut host_seen = false;
    let mut host_ok = false;
    for line in lines {
        if line.is_empty() {
            break;
        }
        if let Some((name, value)) = line.split_once(':') {
            if name.eq_ignore_ascii_case("host") {
                if host_seen {
                    host_ok = false;
                    break;
                }
                host_seen = true;
                host_ok = value.trim() == expected_host;
            }
        }
    }
    if !host_seen || !host_ok {
        write_http(
            &mut stream,
            "400 Bad Request",
            "<!doctype html><meta charset=utf-8><title>Fast Chat</title><p>Invalid Host.</p>",
        );
        return None;
    }
    let (raw_path, fragment_absent) = match target.split_once('#') {
        Some((p, _)) => (p, false),
        None => (target, true),
    };
    let path_only = raw_path.split('?').next().unwrap_or("");
    if path_only != path {
        write_http(
            &mut stream,
            "404 Not Found",
            "<!doctype html><meta charset=utf-8><title>Fast Chat</title><p>Not found.</p>",
        );
        return None;
    }
    let query = raw_path.split_once('?').map(|(_, q)| q).unwrap_or("");
    let pairs = match parse_strict_pairs(query) {
        Ok(p) => p,
        Err(_) => {
            write_http(
                &mut stream,
                "400 Bad Request",
                "<!doctype html><meta charset=utf-8><title>Fast Chat</title><p>Invalid sign-in callback.</p>",
            );
            return None;
        }
    };
    let has_frag = pairs.iter().any(|(k, _)| k == "frag");
    let has_callback_param = pairs
        .iter()
        .any(|(k, _)| k == "code" || k == "error" || k == "linked");
    if !has_frag && !has_callback_param && fragment_absent {
        // Browser dropped `#linked=ok`/`#error=...`; bounce fragment into query.
        write_http(&mut stream, "200 OK", FRAGMENT_BOUNCE_HTML);
        return None;
    }
    // Merge query params with bounced fragment (or direct fragment params).
    let mut merged = Vec::new();
    let mut frag_pairs = Vec::new();
    for (key, value) in pairs {
        if key == "frag" {
            if !frag_pairs.is_empty() {
                write_http(
                    &mut stream,
                    "400 Bad Request",
                    "<!doctype html><meta charset=utf-8><title>Fast Chat</title><p>Invalid sign-in callback.</p>",
                );
                return None;
            }
            match parse_strict_pairs(&value) {
                Ok(p) => frag_pairs.extend(p),
                Err(_) => {
                    write_http(
                        &mut stream,
                        "400 Bad Request",
                        "<!doctype html><meta charset=utf-8><title>Fast Chat</title><p>Invalid sign-in callback.</p>",
                    );
                    return None;
                }
            }
        } else {
            merged.push((key, value));
        }
    }
    merged.extend(frag_pairs);
    let cb = match callback_from_pairs(merged, Vec::new()) {
        Ok(cb) => cb,
        Err(_) => {
            write_http(
                &mut stream,
                "400 Bad Request",
                "<!doctype html><meta charset=utf-8><title>Fast Chat</title><p>Invalid sign-in callback.</p>",
            );
            return None;
        }
    };
    if cb.state.as_deref() != Some(state_nonce) {
        write_http(
            &mut stream,
            "400 Bad Request",
            "<!doctype html><meta charset=utf-8><title>Fast Chat</title><p>Invalid sign-in callback state.</p>",
        );
        return None;
    }
    if cb.error.is_some() {
        write_http(
            &mut stream,
            "400 Bad Request",
            "<!doctype html><meta charset=utf-8><title>Fast Chat</title><p>Sign-in was not completed. Return to Fast Chat and try again.</p>",
        );
        return Some(Ok(Some(cb)));
    }
    if cb.linked {
        write_http(
            &mut stream,
            "200 OK",
            "<!doctype html><meta charset=utf-8><title>Fast Chat</title><p>Single sign-on connected. You can return to Fast Chat.</p>",
        );
    } else {
        write_http(
            &mut stream,
            "200 OK",
            "<!doctype html><meta charset=utf-8><title>Fast Chat</title><p>Sign-in received. You can return to Fast Chat.</p>",
        );
    }
    Some(Ok(Some(cb)))
}

const FRAGMENT_BOUNCE_HTML: &str = r#"<!doctype html><html><head><meta charset="utf-8"><title>Fast Chat</title></head><body><p>Completing sign-in…</p><script>
(function () {
  var h = location.hash ? location.hash.slice(1) : "";
  if (h) {
    var sep = location.search ? "&" : "?";
    location.replace(location.pathname + location.search + sep + "frag=" + encodeURIComponent(h));
  }
})();
</script></body></html>"#;

fn write_http(stream: &mut TcpStream, status: &str, body: &str) {
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(response.as_bytes());
    let _ = stream.flush();
}
