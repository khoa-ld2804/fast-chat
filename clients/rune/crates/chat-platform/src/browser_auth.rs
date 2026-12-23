//! Browser OIDC handoff: open authorization URL, receive loopback redirect.

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use crate::PlatformError;

/// Parsed OAuth/OIDC redirect (`code` + `state`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AuthCallback {
    pub code: String,
    pub state: String,
}

impl AuthCallback {
    /// Parse `/callback?code=...&state=...` request target.
    pub fn from_redirect_target(target: &str) -> Result<Self, PlatformError> {
        let Some((_, query)) = target.split_once('?') else {
            return Err(PlatformError::InvalidInput(
                "redirect missing query string".into(),
            ));
        };
        if target.len() > 4096 || target.chars().any(|c| c.is_control() || c.is_whitespace()) {
            return Err(PlatformError::InvalidInput(
                "redirect target contains invalid characters".into(),
            ));
        }
        let mut code = None;
        let mut state = None;
        let mut error = None;
        for pair in query.split('&') {
            let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
            let value = percent_decode(value);
            match key {
                "code" if code.is_none() => code = Some(value),
                "state" if state.is_none() => state = Some(value),
                "error" if error.is_none() => error = Some(value),
                _ => {}
            }
        }
        if let Some(error) = error {
            return Err(PlatformError::InvalidInput(format!(
                "authorization failed: {error}"
            )));
        }
        let code = code
            .filter(|v| !v.is_empty())
            .ok_or_else(|| PlatformError::InvalidInput("missing code".into()))?;
        let state = state
            .filter(|v| !v.is_empty())
            .ok_or_else(|| PlatformError::InvalidInput("missing state".into()))?;
        Ok(Self { code, state })
    }
}

fn percent_decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'%' if i + 2 < bytes.len() => {
                let hi = (bytes[i + 1] as char).to_digit(16);
                let lo = (bytes[i + 2] as char).to_digit(16);
                if let (Some(hi), Some(lo)) = (hi, lo) {
                    out.push((hi * 16 + lo) as u8);
                    i += 3;
                } else {
                    out.push(bytes[i]);
                    i += 1;
                }
            }
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            b => {
                out.push(b);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// A bound loopback redirect listener on `127.0.0.1:<ephemeral>`.
pub struct LoopbackAuth {
    listener: TcpListener,
    path: String,
    pub redirect_uri: String,
}

impl LoopbackAuth {
    /// Bind an ephemeral localhost port for the OAuth redirect URI.
    pub fn bind(path: &str) -> Result<Self, PlatformError> {
        let listener = TcpListener::bind(("127.0.0.1", 0))?;
        let port = listener.local_addr()?.port();
        let path = if path.is_empty() {
            "/".to_owned()
        } else if path.starts_with('/') {
            path.to_owned()
        } else {
            format!("/{path}")
        };
        if path.len() > 256
            || path
                .chars()
                .any(|c| !c.is_ascii_graphic() || matches!(c, '?' | '#' | '\\'))
        {
            return Err(PlatformError::InvalidInput(
                "redirect path must be an ASCII path without query or fragment".into(),
            ));
        }
        let redirect_uri = format!("http://127.0.0.1:{port}{path}");
        Ok(Self {
            listener,
            path,
            redirect_uri,
        })
    }

    /// Wait for one redirect callback and validate `expected_state`.
    pub fn wait_for_callback(
        self,
        expected_state: &str,
        timeout: Duration,
    ) -> Result<AuthCallback, PlatformError> {
        self.listener.set_nonblocking(true)?;
        let deadline = Instant::now() + timeout;
        loop {
            match self.listener.accept() {
                Ok((stream, _)) => {
                    // A malformed, mismatched, or stalled local request must not
                    // abort the whole sign-in flow; respond and keep waiting.
                    match handle_browser_request(stream, expected_state, &self.path) {
                        Ok(Some(callback)) => return Ok(callback),
                        Ok(None) | Err(_) => {}
                    }
                }
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    if Instant::now() >= deadline {
                        return Err(PlatformError::Timeout);
                    }
                    std::thread::sleep(Duration::from_millis(15));
                }
                Err(e) => return Err(e.into()),
            }
            if Instant::now() >= deadline {
                return Err(PlatformError::Timeout);
            }
        }
    }
}

const MAX_HTTP_REQUEST_BYTES: usize = 8192;
const REQUEST_READ_TIMEOUT: Duration = Duration::from_millis(500);

fn write_http_response(stream: &mut TcpStream, status: &str, body: &str) {
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n{body}",
        body.len(),
    );
    let _ = stream.write_all(response.as_bytes());
    let _ = stream.flush();
}

fn handle_browser_request(
    mut stream: TcpStream,
    expected_state: &str,
    expected_path: &str,
) -> Result<Option<AuthCallback>, PlatformError> {
    stream.set_read_timeout(Some(REQUEST_READ_TIMEOUT))?;
    stream.set_write_timeout(Some(REQUEST_READ_TIMEOUT))?;
    let mut request = Vec::with_capacity(1024);
    let mut chunk = [0u8; 1024];
    loop {
        let n = match stream.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => n,
            Err(e)
                if matches!(
                    e.kind(),
                    std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut
                ) =>
            {
                write_http_response(&mut stream, "408 Request Timeout", "Request timed out.");
                return Ok(None);
            }
            Err(e) => return Err(e.into()),
        };
        request.extend_from_slice(&chunk[..n]);
        if request.len() > MAX_HTTP_REQUEST_BYTES {
            write_http_response(
                &mut stream,
                "431 Request Header Fields Too Large",
                "Request too large.",
            );
            return Ok(None);
        }
        if request.windows(4).any(|w| w == b"\r\n\r\n") || request.windows(2).any(|w| w == b"\n\n")
        {
            break;
        }
    }
    let Ok(request) = std::str::from_utf8(&request) else {
        write_http_response(&mut stream, "400 Bad Request", "Malformed request.");
        return Ok(None);
    };
    let mut parts = request
        .lines()
        .next()
        .unwrap_or_default()
        .split_whitespace();
    let method = parts.next().unwrap_or_default();
    let target = parts.next().unwrap_or_default();
    let version = parts.next().unwrap_or_default();
    if !version.starts_with("HTTP/1.") {
        write_http_response(&mut stream, "400 Bad Request", "Malformed request.");
        return Ok(None);
    }
    if method != "GET" {
        write_http_response(&mut stream, "405 Method Not Allowed", "GET required.");
        return Ok(None);
    }
    let (path, _) = target.split_once('?').unwrap_or((target, ""));
    if !target.starts_with('/') || path != expected_path {
        write_http_response(&mut stream, "404 Not Found", "Not found.");
        return Ok(None);
    }
    match AuthCallback::from_redirect_target(target) {
        Ok(callback) if callback.state == expected_state => {
            write_http_response(
                &mut stream,
                "200 OK",
                "Fast Chat sign-in complete. You can close this tab.",
            );
            Ok(Some(callback))
        }
        Ok(_) => {
            write_http_response(
                &mut stream,
                "400 Bad Request",
                "Sign-in state mismatch. Please retry from the app.",
            );
            Ok(None)
        }
        Err(_) => {
            write_http_response(
                &mut stream,
                "400 Bad Request",
                "Sign-in failed. You can close this tab.",
            );
            Ok(None)
        }
    }
}

/// What the browser/auth adapter needs to hand off an authorization URL.
pub trait BrowserAuthService: Send + Sync {
    /// Open an authorization URL in the system browser.
    fn open_url(&self, url: &str) -> Result<(), PlatformError>;
}

/// Validate an authorization URL with a real parser: `https://` anywhere
/// (valid host, optional valid port, no credentials) or loopback-only `http://`
/// (`localhost` / IPv4 loopback / IPv6 loopback). Rejects whitespace, control
/// characters and backslashes.
fn validate_auth_url(url: &str) -> Result<(), PlatformError> {
    let invalid = |msg: &str| PlatformError::InvalidInput(msg.to_owned());
    if url.is_empty()
        || url.len() > 4096
        || url
            .chars()
            .any(|c| c.is_control() || c.is_whitespace() || matches!(c, '\\' | '"'))
    {
        return Err(invalid(
            "auth URL contains invalid characters or is too long",
        ));
    }
    let (scheme, rest) = url
        .split_once("://")
        .ok_or_else(|| invalid("auth URL missing scheme"))?;
    let scheme = scheme.to_ascii_lowercase();
    if scheme != "https" && scheme != "http" {
        return Err(invalid("only https or loopback http auth URLs are allowed"));
    }
    let authority_end = rest.find(['/', '?', '#']).unwrap_or(rest.len());
    let authority = &rest[..authority_end];
    if authority.is_empty() {
        return Err(invalid("auth URL is missing a host"));
    }
    if authority.contains('@') {
        return Err(invalid("auth URL must not contain credentials"));
    }
    let (host, port) = split_authority_host_port(authority)?;
    if let Some(port) = port {
        if port.is_empty() || port.len() > 5 || !port.bytes().all(|b| b.is_ascii_digit()) {
            return Err(invalid("auth URL has an invalid port"));
        }
        let parsed: u16 = port
            .parse()
            .map_err(|_| invalid("auth URL has an invalid port"))?;
        if parsed == 0 {
            return Err(invalid("auth URL port must be non-zero"));
        }
    }
    let is_loopback = validate_hostname(host)?;
    if scheme == "http" && !is_loopback {
        return Err(invalid("only https or loopback auth URLs are allowed"));
    }
    Ok(())
}

/// Split authority into host (IPv6 brackets retained) and optional port.
fn split_authority_host_port(authority: &str) -> Result<(&str, Option<&str>), PlatformError> {
    let invalid = || PlatformError::InvalidInput("auth URL has an invalid authority".into());
    if authority.starts_with('[') {
        let close = authority.find(']').ok_or_else(invalid)?;
        let host = &authority[..=close];
        let rest = &authority[close + 1..];
        if rest.is_empty() {
            return Ok((host, None));
        }
        let port = rest.strip_prefix(':').ok_or_else(invalid)?;
        return Ok((host, Some(port)));
    }
    match authority.split_once(':') {
        Some((host, port)) => {
            if host.contains(':') || host.is_empty() {
                return Err(invalid());
            }
            Ok((host, Some(port)))
        }
        None => Ok((authority, None)),
    }
}

/// Returns whether the host is loopback; validates DNS/IP syntax.
fn validate_hostname(host: &str) -> Result<bool, PlatformError> {
    let invalid = || PlatformError::InvalidInput("auth URL has an invalid host".into());
    if host.is_empty() {
        return Err(invalid());
    }
    if let Some(inner) = host.strip_prefix('[').and_then(|h| h.strip_suffix(']')) {
        let ip: std::net::Ipv6Addr = inner.parse().map_err(|_| invalid())?;
        return Ok(ip.is_loopback());
    }
    if host.contains(['[', ']', '%', '/', '?', '#']) {
        return Err(invalid());
    }
    if host.chars().all(|c| c.is_ascii_digit() || c == '.') {
        let ip: std::net::Ipv4Addr = host.parse().map_err(|_| invalid())?;
        return Ok(ip.is_loopback());
    }
    if host.len() > 253 {
        return Err(invalid());
    }
    let mut labels = host.split('.');
    if host.ends_with('.') {
        return Err(invalid());
    }
    for label in &mut labels {
        if label.is_empty()
            || label.len() > 63
            || label.starts_with('-')
            || label.ends_with('-')
            || !label
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-')
        {
            return Err(invalid());
        }
    }
    Ok(host.eq_ignore_ascii_case("localhost"))
}

fn spawn_and_reap(command: &mut std::process::Command) -> Result<(), PlatformError> {
    let mut child = command.spawn().map_err(PlatformError::Io)?;
    // Reap the short-lived opener asynchronously so it cannot become a zombie.
    let _ = std::thread::Builder::new()
        .name("browser-opener-reap".into())
        .spawn(move || {
            let _ = child.wait();
        });
    Ok(())
}

/// Opens the system browser. Linux uses `xdg-open`; macOS `open`; Windows
/// uses `rundll32 url.dll,FileProtocolHandler` (no cmd.exe shell parsing).
/// Android/iOS need a host bridge (or the deep-link flow via
/// `App::on_open_url`); the trait returns `Unsupported` there instead of
/// spawning a desktop command.
#[derive(Debug, Default)]
pub struct DesktopBrowserAuth;

impl BrowserAuthService for DesktopBrowserAuth {
    fn open_url(&self, url: &str) -> Result<(), PlatformError> {
        validate_auth_url(url)?;
        #[cfg(target_os = "linux")]
        {
            spawn_and_reap(std::process::Command::new("xdg-open").arg(url))
        }
        #[cfg(target_os = "macos")]
        {
            spawn_and_reap(std::process::Command::new("open").arg(url))
        }
        #[cfg(target_os = "windows")]
        {
            spawn_and_reap(
                std::process::Command::new("rundll32.exe")
                    .args(["url.dll,FileProtocolHandler", url]),
            )
        }
        #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
        {
            Err(PlatformError::Unsupported("browser auth"))
        }
    }
}

/// Records the last opened URL; no OS browser (tests / stubs). `Debug` redacts
/// the URL (it contains OAuth state/PKCE parameters).
#[derive(Default)]
pub struct MemoryBrowserAuth {
    last_url: Mutex<Option<String>>,
}

impl std::fmt::Debug for MemoryBrowserAuth {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("MemoryBrowserAuth")
            .field("has_url", &self.last_url().is_some())
            .finish()
    }
}

impl MemoryBrowserAuth {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn last_url(&self) -> Option<String> {
        self.last_url
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }
}

impl BrowserAuthService for MemoryBrowserAuth {
    fn open_url(&self, url: &str) -> Result<(), PlatformError> {
        validate_auth_url(url)?;
        *self.last_url.lock().unwrap_or_else(|e| e.into_inner()) = Some(url.to_owned());
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_callback_target() {
        let cb = AuthCallback::from_redirect_target("/callback?code=a%20b&state=xyz").unwrap();
        assert_eq!(cb.code, "a b");
        assert_eq!(cb.state, "xyz");
        assert!(AuthCallback::from_redirect_target("/callback?state=xyz").is_err());
    }

    #[test]
    fn loopback_receives_callback() {
        let auth = LoopbackAuth::bind("/callback").unwrap();
        let url = auth.redirect_uri.clone();
        let handle = std::thread::spawn(move || {
            let mut stream = TcpStream::connect(
                url.trim_start_matches("http://")
                    .trim_end_matches("/callback"),
            )
            .unwrap();
            stream
                .write_all(
                    b"GET /callback?code=abc&state=st123 HTTP/1.1\r\nHost: localhost\r\n\r\n",
                )
                .unwrap();
        });
        let cb = auth
            .wait_for_callback("st123", Duration::from_secs(2))
            .unwrap();
        handle.join().unwrap();
        assert_eq!(cb.code, "abc");
        assert_eq!(cb.state, "st123");
    }

    #[test]
    fn memory_browser_records_valid_url_only() {
        let auth = MemoryBrowserAuth::new();
        auth.open_url("https://example.test/auth?a=1&b=2").unwrap();
        assert_eq!(
            auth.last_url().as_deref(),
            Some("https://example.test/auth?a=1&b=2")
        );
        assert!(auth.open_url("javascript:alert(1)").is_err());
        let dbg = format!("{auth:?}");
        assert!(!dbg.contains("example.test"));
        assert!(dbg.contains("has_url: true"));
    }

    #[test]
    fn validates_auth_urls_strictly() {
        // Valid forms.
        for ok in [
            "https://accounts.example.test/o/oauth2/auth?client_id=x&redirect_uri=http%3A%2F%2F127.0.0.1%3A1%2Fcallback",
            "https://example.test:8443/auth",
            "https://127.0.0.1:8443/auth",
            "http://127.0.0.1:53682/callback?code=x",
            "http://localhost:53682/callback",
            "http://[::1]:53682/callback",
            "HTTPS://Example.TEST/auth",
        ] {
            validate_auth_url(ok).unwrap_or_else(|e| panic!("{ok} rejected: {e}"));
        }
        // Prefix bypasses, userinfo, bad ports, non-loopback http, malformed.
        for bad in [
            "http://127.0.0.1@evil.example/callback",
            "http://localhost.evil.example/callback",
            "http://127.0.0.1.evil.example/callback",
            "http://localhost:80@evil.example/",
            "http://example.com/auth",
            "http://192.168.1.1/auth",
            "http://127.0.0.1:0/auth",
            "http://127.0.0.1:99999/auth",
            "http://127.0.0.1:abc/auth",
            "http://127.0.0.1:/auth",
            "https://user:pass@example.test/auth",
            "https://example.test:bad/auth",
            "https:///auth",
            "https://exa mple.test/auth",
            "https://example.test/auth\nX: 1",
            "https://example.test\\@evil.example/",
            "http://[::1/auth",
            "http://[::2]/auth",
            "javascript:alert(1)",
            "file:///etc/passwd",
        ] {
            assert!(validate_auth_url(bad).is_err(), "{bad} should be rejected");
        }
    }

    #[test]
    fn loopback_ignores_bad_requests_until_valid_callback() {
        let auth = LoopbackAuth::bind("/callback").unwrap();
        let url = auth.redirect_uri.clone();
        let handle = std::thread::spawn(move || {
            let addr = url
                .trim_start_matches("http://")
                .trim_end_matches("/callback")
                .to_owned();
            let send = |req: &[u8]| {
                let mut stream = TcpStream::connect(&addr).unwrap();
                let _ = stream.write_all(req);
                let mut buf = [0u8; 128];
                let _ = stream.read(&mut buf);
            };
            // Stalled local connection: connects and sends nothing.
            let stalled = TcpStream::connect(&addr).unwrap();
            send(b"POST /callback?code=abc&state=st123 HTTP/1.1\r\nHost: x\r\n\r\n");
            send(b"GET /favicon.ico HTTP/1.1\r\nHost: x\r\n\r\n");
            send(b"GET /callback?code=abc&state=wrong HTTP/1.1\r\nHost: x\r\n\r\n");
            send(b"GET /callback?state=st123 HTTP/1.1\r\nHost: x\r\n\r\n");
            std::thread::sleep(Duration::from_millis(600));
            drop(stalled);
            send(b"GET /callback?code=abc&state=st123 HTTP/1.1\r\nHost: localhost\r\n\r\n");
        });
        let cb = auth
            .wait_for_callback("st123", Duration::from_secs(5))
            .unwrap();
        handle.join().unwrap();
        assert_eq!(cb.code, "abc");
        assert_eq!(cb.state, "st123");
    }

    #[test]
    fn loopback_rejects_invalid_redirect_path() {
        assert!(LoopbackAuth::bind("/callback?bad").is_err());
        assert!(LoopbackAuth::bind("/bad path").is_err());
    }
}
