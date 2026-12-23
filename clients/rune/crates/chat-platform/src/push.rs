//! Push notification registration seam (mobile APNs/FCM; desktop no-op).

use crate::PlatformError;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PushPlatform {
    Apns,
    Fcm,
    Desktop,
}

/// Push token registered with the Go core via `PushService` RPCs.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PushRegistration {
    pub platform: PushPlatform,
    /// APNs hex device token or FCM registration token.
    pub token: String,
}

/// Thin bridge over APNs/FCM SDKs. Tokens are forwarded by feature code to
/// `chat_proto::PushServiceClient` (`RegisterPushToken`) once signed in.
pub trait PushService: Send + Sync {
    /// Current push token if permission is granted; `None` when unavailable.
    fn current_registration(&self) -> Result<Option<PushRegistration>, PlatformError>;
    /// Request push permission from the OS (mobile prompts; desktop no-op).
    fn request_permission(&self) -> Result<bool, PlatformError>;
}

/// Stub used on desktop and until Android/iOS bridges are wired.
///
/// Rune (`rune-notify`) has no APNs/FCM device-token bridge in this pinned
/// revision; see `clients/rune/README.md` for the host plugin prerequisites.
#[derive(Debug, Default)]
pub struct StubPushService;

impl PushService for StubPushService {
    fn current_registration(&self) -> Result<Option<PushRegistration>, PlatformError> {
        Ok(None)
    }

    fn request_permission(&self) -> Result<bool, PlatformError> {
        Ok(false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stub_push_has_no_registration() {
        let push = StubPushService;
        assert_eq!(push.current_registration().unwrap(), None);
        assert!(!push.request_permission().unwrap());
    }
}
