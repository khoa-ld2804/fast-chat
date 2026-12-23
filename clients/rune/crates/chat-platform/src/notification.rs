//! Local notification adapter.

use std::sync::mpsc;
use std::time::Duration;

use crate::PlatformError;

/// Notification permission state (mobile / desktop).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PermissionState {
    Granted,
    Denied,
    Prompt,
    /// Notifications are not available on this target/build (e.g. unbundled
    /// app); UI should not point the user at system settings.
    Unsupported,
}

/// Local notification payload. Message content must stay out of logs.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Notification {
    pub title: String,
    pub body: String,
    /// Collapse/replace key (e.g. per room); optional.
    pub tag: Option<String>,
    /// Suppress sound/vibration when true.
    pub silent: bool,
}

impl Notification {
    pub fn new(title: impl Into<String>, body: impl Into<String>) -> Self {
        Self {
            title: title.into(),
            body: body.into(),
            tag: None,
            silent: false,
        }
    }
}

/// OS local notification sink.
pub trait NotificationService: Send + Sync {
    fn permission_state(&self) -> Result<PermissionState, PlatformError>;
    fn request_permission(&self) -> Result<PermissionState, PlatformError>;
    fn notify(&self, notification: &Notification) -> Result<(), PlatformError>;
}

/// Future returned by the async permission helpers; runs the blocking OS call
/// on a dedicated thread so callers on a UI/async runtime never block.
pub struct PermissionFuture {
    rx: mpsc::Receiver<Result<PermissionState, PlatformError>>,
    waker: std::sync::Arc<std::sync::Mutex<Option<std::task::Waker>>>,
}

impl std::future::Future for PermissionFuture {
    type Output = Result<PermissionState, PlatformError>;

    fn poll(
        self: std::pin::Pin<&mut Self>,
        cx: &mut std::task::Context<'_>,
    ) -> std::task::Poll<Self::Output> {
        match self.rx.try_recv() {
            Ok(result) => std::task::Poll::Ready(result),
            Err(mpsc::TryRecvError::Empty) => {
                *self.waker.lock().unwrap_or_else(|e| e.into_inner()) = Some(cx.waker().clone());
                match self.rx.try_recv() {
                    Ok(result) => std::task::Poll::Ready(result),
                    Err(mpsc::TryRecvError::Empty) => std::task::Poll::Pending,
                    Err(mpsc::TryRecvError::Disconnected) => std::task::Poll::Ready(Err(
                        PlatformError::Storage("permission worker failed".into()),
                    )),
                }
            }
            Err(mpsc::TryRecvError::Disconnected) => std::task::Poll::Ready(Err(
                PlatformError::Storage("permission worker failed".into()),
            )),
        }
    }
}

fn spawn_permission_future(
    service: std::sync::Arc<dyn NotificationService>,
    request: bool,
) -> PermissionFuture {
    let (tx, rx) = mpsc::channel();
    let waker: std::sync::Arc<std::sync::Mutex<Option<std::task::Waker>>> =
        std::sync::Arc::new(std::sync::Mutex::new(None));
    let waker_thread = waker.clone();
    let spawned = std::thread::Builder::new()
        .name("notification-permission".into())
        .spawn(move || {
            let result = if request {
                service.request_permission()
            } else {
                service.permission_state()
            };
            let _ = tx.send(result);
            if let Some(waker) = waker_thread
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .take()
            {
                waker.wake();
            }
        });
    if spawned.is_err() {
        let (tx2, rx2) = mpsc::channel();
        let _ = tx2.send(Err(PlatformError::Storage(
            "failed to spawn permission worker".into(),
        )));
        return PermissionFuture { rx: rx2, waker };
    }
    PermissionFuture { rx, waker }
}

/// Query permission without blocking the caller's thread.
pub fn permission_state_async(
    service: std::sync::Arc<dyn NotificationService>,
) -> PermissionFuture {
    spawn_permission_future(service, false)
}

/// Request permission (may wait for a user prompt) off the caller's thread.
pub fn request_permission_async(
    service: std::sync::Arc<dyn NotificationService>,
) -> PermissionFuture {
    spawn_permission_future(service, true)
}

/// No-op stub for targets without a native notification bridge yet.
#[derive(Debug, Default)]
pub struct StubNotifier;

impl NotificationService for StubNotifier {
    fn permission_state(&self) -> Result<PermissionState, PlatformError> {
        Ok(PermissionState::Unsupported)
    }

    fn request_permission(&self) -> Result<PermissionState, PlatformError> {
        Ok(PermissionState::Unsupported)
    }

    fn notify(&self, _notification: &Notification) -> Result<(), PlatformError> {
        Err(PlatformError::Unsupported("notifications"))
    }
}

/// App identity for Rune notifications (desktop entry on Linux, AppUserModelID
/// and toast activation scheme on Windows, bundle id on Apple platforms).
pub const APP_ID: &str = "dev.fastchat.rune";
/// Human-readable app name shown in notification UIs.
pub const APP_NAME: &str = "Fast Chat";

/// OS notifications via Rune's first-party `rune-notify` backend.
///
/// Covers Linux (freedesktop / portal), macOS and iOS
/// (`UNUserNotificationCenter`), Windows (WinRT toast), and Android
/// (`NotificationManager`). On Windows, registration sets the
/// `AppUserModelID` and the `fastchat` activation scheme for toast/deep-link
/// activation. On macOS/iOS, notifications require a bundled `.app` with a
/// bundle identifier (`rune bundle` or `scripts/ios-app`).
#[derive(Debug, Default)]
pub struct DesktopNotifier;

fn register_identity() {
    use std::sync::Once;
    static ONCE: Once = Once::new();
    ONCE.call_once(|| {
        let identity = rune_notify::Identity::new(APP_ID, APP_NAME)
            .icon_name(APP_ID)
            .activation("fastchat");
        let _ = rune_notify::register(&identity);
    });
}

fn map_permission(permission: rune_notify::Permission) -> PermissionState {
    use rune_notify::Permission;
    match permission {
        Permission::Allowed | Permission::Provisional => PermissionState::Granted,
        Permission::Denied => PermissionState::Denied,
        Permission::Unavailable => PermissionState::Unsupported,
        Permission::NotDetermined => PermissionState::Prompt,
        _ => PermissionState::Unsupported,
    }
}

/// Rune's permission APIs report through a callback that may run on another
/// thread. The trait is synchronous, so bridge with a bounded wait; callers on
/// a UI/async thread should use [`permission_state_async`] /
/// [`request_permission_async`] instead.
fn query_permission(request: bool, timeout: Duration) -> Result<PermissionState, PlatformError> {
    register_identity();
    let (tx, rx) = mpsc::channel();
    let send = move |permission: rune_notify::Permission| {
        let _ = tx.send(permission);
    };
    if request {
        rune_notify::request_permission(send);
    } else {
        rune_notify::permission(send);
    }
    match rx.recv_timeout(timeout) {
        Ok(permission) => Ok(map_permission(permission)),
        Err(mpsc::RecvTimeoutError::Timeout) => Err(PlatformError::Timeout),
        Err(mpsc::RecvTimeoutError::Disconnected) => Err(PlatformError::Storage(
            "notification permission callback dropped".into(),
        )),
    }
}

impl NotificationService for DesktopNotifier {
    fn permission_state(&self) -> Result<PermissionState, PlatformError> {
        query_permission(false, Duration::from_secs(3))
    }

    fn request_permission(&self) -> Result<PermissionState, PlatformError> {
        // The OS prompt is user-driven; allow up to two minutes for an answer.
        query_permission(true, Duration::from_secs(120))
    }

    fn notify(&self, notification: &Notification) -> Result<(), PlatformError> {
        register_identity();
        if !rune_notify::available() {
            return Err(PlatformError::Unsupported("notifications"));
        }
        let id = notification
            .tag
            .clone()
            .filter(|tag| !tag.is_empty())
            .unwrap_or_else(|| "fastchat-message".to_owned());
        let mut payload = rune_notify::Notification::new(id, notification.title.clone())
            .body(notification.body.clone())
            .sound(!notification.silent);
        if let Some(tag) = &notification.tag {
            payload = payload.group(tag.clone());
        }
        if rune_notify::post(&payload) {
            Ok(())
        } else {
            Err(PlatformError::Storage(
                "notification was not accepted by the OS".into(),
            ))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn permission_mapping() {
        assert_eq!(
            map_permission(rune_notify::Permission::Allowed),
            PermissionState::Granted
        );
        assert_eq!(
            map_permission(rune_notify::Permission::Provisional),
            PermissionState::Granted
        );
        assert_eq!(
            map_permission(rune_notify::Permission::Denied),
            PermissionState::Denied
        );
        assert_eq!(
            map_permission(rune_notify::Permission::Unavailable),
            PermissionState::Unsupported
        );
        assert_eq!(
            map_permission(rune_notify::Permission::NotDetermined),
            PermissionState::Prompt
        );
    }

    #[test]
    fn stub_permission_reports_unsupported_and_async_runs_off_thread() {
        use std::future::Future;
        let stub = std::sync::Arc::new(StubNotifier) as std::sync::Arc<dyn NotificationService>;
        assert_eq!(
            stub.permission_state().unwrap(),
            PermissionState::Unsupported
        );
        assert_eq!(
            stub.request_permission().unwrap(),
            PermissionState::Unsupported
        );
        let mut fut = Box::pin(request_permission_async(stub));
        let mut cx = std::task::Context::from_waker(std::task::Waker::noop());
        let result = loop {
            if let std::task::Poll::Ready(result) = fut.as_mut().poll(&mut cx) {
                break result;
            }
            std::thread::yield_now();
        };
        assert_eq!(result.unwrap(), PermissionState::Unsupported);
    }

    #[test]
    fn notification_builder_defaults() {
        let n = Notification::new("Title", "Body");
        assert_eq!(n.title, "Title");
        assert_eq!(n.body, "Body");
        assert!(n.tag.is_none());
        assert!(!n.silent);
    }
}
