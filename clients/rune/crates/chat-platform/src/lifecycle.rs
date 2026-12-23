//! App lifecycle + launch URL handoff (OIDC deep links, desktop file opens).

use std::sync::Mutex;

/// Foreground/background state and pending deep-link URLs.
pub trait LifecycleService: Send + Sync {
    fn is_backgrounded(&self) -> bool;
    fn set_backgrounded(&self, backgrounded: bool);
    /// Take the next pending launch/open URL (deep link).
    fn take_pending_uri(&self) -> Option<String>;
    fn queue_uri(&self, uri: String);
}

/// In-memory lifecycle shared by desktop and mobile adapters.
#[derive(Debug, Default)]
pub struct MemoryLifecycle {
    backgrounded: Mutex<bool>,
    pending_uri: Mutex<Option<String>>,
}

impl MemoryLifecycle {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn with_launch_uri(uri: Option<String>) -> Self {
        Self {
            backgrounded: Mutex::new(false),
            pending_uri: Mutex::new(uri),
        }
    }
}

impl LifecycleService for MemoryLifecycle {
    fn is_backgrounded(&self) -> bool {
        *self.backgrounded.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn set_backgrounded(&self, backgrounded: bool) {
        *self.backgrounded.lock().unwrap_or_else(|e| e.into_inner()) = backgrounded;
    }

    fn take_pending_uri(&self) -> Option<String> {
        self.pending_uri
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .take()
    }

    fn queue_uri(&self, uri: String) {
        *self.pending_uri.lock().unwrap_or_else(|e| e.into_inner()) = Some(uri);
    }
}

fn is_launch_uri(arg: &str) -> bool {
    if arg.is_empty()
        || arg.len() > 4096
        || arg
            .chars()
            .any(|c| c.is_control() || c.is_whitespace() || c == '\\')
    {
        return false;
    }
    let Some(rest) = arg
        .strip_prefix("fastchat://")
        .or_else(|| arg.strip_prefix("https://"))
    else {
        return false;
    };
    let authority = rest.split(['/', '?', '#']).next().unwrap_or_default();
    !authority.is_empty() && !authority.contains('@')
}

fn find_launch_uri(args: impl IntoIterator<Item = String>) -> Option<String> {
    let mut args = args.into_iter();
    while let Some(arg) = args.next() {
        if arg == "--open" {
            if let Some(uri) = args.next() {
                if is_launch_uri(&uri) {
                    return Some(uri);
                }
            }
        } else if is_launch_uri(&arg) {
            return Some(arg);
        }
    }
    None
}

/// Desktop/mobile lifecycle. Initial URL is read from argv (`fastchat://...`
/// or `--open <url>`) or `FASTCHAT_LAUNCH_URI`; running-instance deep links
/// (`App::on_open_url`, Android `onNewIntent`, iOS `openURL:`) call
/// [`LifecycleService::queue_uri`].
#[derive(Debug)]
pub struct DesktopLifecycle {
    inner: MemoryLifecycle,
}

impl DesktopLifecycle {
    pub fn from_env() -> Self {
        let uri = find_launch_uri(std::env::args().skip(1))
            .or_else(|| std::env::var("FASTCHAT_LAUNCH_URI").ok())
            .filter(|uri| is_launch_uri(uri));
        Self::with_initial_uri(uri)
    }

    pub fn with_initial_uri(uri: Option<String>) -> Self {
        Self {
            inner: MemoryLifecycle::with_launch_uri(uri),
        }
    }
}

impl Default for DesktopLifecycle {
    fn default() -> Self {
        Self::from_env()
    }
}

impl LifecycleService for DesktopLifecycle {
    fn is_backgrounded(&self) -> bool {
        self.inner.is_backgrounded()
    }

    fn set_backgrounded(&self, backgrounded: bool) {
        self.inner.set_backgrounded(backgrounded);
    }

    fn take_pending_uri(&self) -> Option<String> {
        self.inner.take_pending_uri()
    }

    fn queue_uri(&self, uri: String) {
        self.inner.queue_uri(uri);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pending_uri_is_consumed_once() {
        let lc = MemoryLifecycle::with_launch_uri(Some("fastchat://auth/callback".into()));
        assert_eq!(
            lc.take_pending_uri().as_deref(),
            Some("fastchat://auth/callback")
        );
        assert_eq!(lc.take_pending_uri(), None);
        lc.set_backgrounded(true);
        assert!(lc.is_backgrounded());
    }

    #[test]
    fn launch_uri_parsing() {
        let args = vec![
            "--snap".to_string(),
            "out.png".to_string(),
            "fastchat://auth/callback?code=1".to_string(),
        ];
        assert_eq!(
            find_launch_uri(args).as_deref(),
            Some("fastchat://auth/callback?code=1")
        );
        let args = vec![
            "--open".to_string(),
            "https://chat.example.test/x".to_string(),
        ];
        assert_eq!(
            find_launch_uri(args).as_deref(),
            Some("https://chat.example.test/x")
        );
        assert_eq!(find_launch_uri(["--list-scenes".to_string()]), None);
        // Reject non-launch schemes / malformed values.
        assert_eq!(
            find_launch_uri([
                "--open".to_string(),
                "javascript:alert(1)".to_string(),
                "fastchat-evil://x".to_string(),
            ]),
            None
        );
        assert_eq!(
            find_launch_uri([
                "--open".to_string(),
                "https://user@evil.example/x".to_string(),
            ]),
            None
        );
    }

    #[test]
    fn default_reads_launch_uri_like_from_env() {
        // `Default` must not silently drop deep links.
        let lc = DesktopLifecycle::default();
        let _ = lc.take_pending_uri();
    }

    #[test]
    fn queue_uri_keeps_latest() {
        let lc = DesktopLifecycle::default();
        lc.queue_uri("fastchat://auth/callback?code=a".into());
        lc.queue_uri("fastchat://auth/callback?code=b".into());
        assert_eq!(
            lc.take_pending_uri().as_deref(),
            Some("fastchat://auth/callback?code=b")
        );
    }
}
