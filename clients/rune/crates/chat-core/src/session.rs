//! Opaque bearer-token session state persisted through a [`SecretStore`].
//!
//! The core issues opaque `ct1_...` tokens (no client-side JWT parsing) with
//! an explicit `expires_at` timestamp. Only the token + non-secret metadata are
//! stored; message content never enters this store.

use std::sync::{Arc, RwLock};

use chat_platform::{PlatformError, SecretStore};
use prost_types::Timestamp;

use crate::CoreError;

/// Default secret-store key for the session bundle.
pub const SESSION_SECRET_KEY: &str = "session.v1";

/// Persisted session metadata (serialized into the platform secret store).
/// `Debug` redacts the bearer token.
#[derive(Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct StoredSession {
    pub token: String,
    pub session_id: String,
    pub user_id: String,
    /// Unix epoch milliseconds; `0` when the server omitted expiry.
    pub expires_at_ms: i64,
    /// End of fresh-auth step-up window, when issued.
    pub step_up_expires_at_ms: i64,
    pub email_verified: bool,
    pub mfa_verified: bool,
}

impl StoredSession {
    /// Build from `chat.v1.SessionGrant`. Rejects an empty token.
    pub fn from_grant(grant: &crate::proto::SessionGrant) -> Result<Self, CoreError> {
        if grant.token.is_empty() {
            return Err(CoreError::Protocol(
                "session grant is missing an opaque token".into(),
            ));
        }
        Ok(Self {
            token: grant.token.clone(),
            session_id: grant.session_id.clone(),
            user_id: grant
                .user
                .as_ref()
                .map(|u| u.id.clone())
                .unwrap_or_default(),
            expires_at_ms: timestamp_ms(grant.expires_at.as_ref()),
            step_up_expires_at_ms: timestamp_ms(grant.step_up_expires_at.as_ref()),
            email_verified: grant.email_verified,
            mfa_verified: grant.mfa_verified,
        })
    }

    pub fn is_expired(&self, now_ms: i64) -> bool {
        self.expires_at_ms > 0 && now_ms >= self.expires_at_ms
    }
}

impl std::fmt::Debug for StoredSession {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("StoredSession")
            .field("has_token", &!self.token.is_empty())
            .field("token_len", &self.token.len())
            .field("session_id", &self.session_id)
            .field("user_id", &self.user_id)
            .field("expires_at_ms", &self.expires_at_ms)
            .field("step_up_expires_at_ms", &self.step_up_expires_at_ms)
            .field("email_verified", &self.email_verified)
            .field("mfa_verified", &self.mfa_verified)
            .finish()
    }
}

pub fn timestamp_ms(ts: Option<&Timestamp>) -> i64 {
    ts.map(|t| {
        let nanos_ms = i64::from(t.nanos.clamp(0, 999_999_999)) / 1_000_000;
        t.seconds.saturating_mul(1000).saturating_add(nanos_ms)
    })
    .unwrap_or(0)
}

/// Session state machine shared by UI + RPC layers.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub enum SessionState {
    #[default]
    SignedOut,
    SignedIn(StoredSession),
}

impl SessionState {
    pub fn session(&self) -> Option<&StoredSession> {
        match self {
            SessionState::SignedIn(session) => Some(session),
            SessionState::SignedOut => None,
        }
    }

    pub fn is_signed_in(&self) -> bool {
        matches!(self, SessionState::SignedIn(_))
    }
}

/// Owns the current session and persists it in the OS secret store.
pub struct SessionManager {
    store: Arc<dyn SecretStore>,
    key: String,
    state: Arc<RwLock<SessionState>>,
}

impl SessionManager {
    pub fn new(store: Box<dyn SecretStore>) -> Self {
        Self::with_key(store, SESSION_SECRET_KEY)
    }

    pub fn with_key(store: Box<dyn SecretStore>, key: impl Into<String>) -> Self {
        Self {
            store: Arc::from(store),
            key: key.into(),
            state: Arc::new(RwLock::new(SessionState::SignedOut)),
        }
    }

    /// Restore a still-valid session from the secret store. Expired or
    /// malformed entries are cleared.
    pub fn restore(&self, now_ms: i64) -> Result<Option<StoredSession>, CoreError> {
        restore_inner(&*self.store, &self.key, &self.state, now_ms)
    }

    /// Blocking secret-store work off the async/UI thread (keyring/keychain).
    pub async fn restore_async(&self, now_ms: i64) -> Result<Option<StoredSession>, CoreError> {
        let store = self.store.clone();
        let key = self.key.clone();
        let state = self.state.clone();
        spawn_blocking(move || restore_inner(&*store, &key, &state, now_ms)).await
    }

    /// Accept an authenticated `SessionGrant` and persist it.
    pub fn accept_grant(
        &self,
        grant: &crate::proto::SessionGrant,
    ) -> Result<StoredSession, CoreError> {
        accept_grant_inner(&*self.store, &self.key, &self.state, grant)
    }

    /// Persist a grant without blocking the async/UI thread.
    pub async fn accept_grant_async(
        &self,
        grant: crate::proto::SessionGrant,
    ) -> Result<StoredSession, CoreError> {
        let store = self.store.clone();
        let key = self.key.clone();
        let state = self.state.clone();
        spawn_blocking(move || accept_grant_inner(&*store, &key, &state, &grant)).await
    }

    /// Apply the result of `SessionService.RefreshSession`.
    pub fn apply_refresh(
        &self,
        token: String,
        expires_at_ms: i64,
    ) -> Result<StoredSession, CoreError> {
        apply_refresh_inner(&*self.store, &self.key, &self.state, token, expires_at_ms)
    }

    /// Apply a refresh result without blocking the async/UI thread.
    pub async fn apply_refresh_async(
        &self,
        token: String,
        expires_at_ms: i64,
    ) -> Result<StoredSession, CoreError> {
        let store = self.store.clone();
        let key = self.key.clone();
        let state = self.state.clone();
        spawn_blocking(move || apply_refresh_inner(&*store, &key, &state, token, expires_at_ms))
            .await
    }

    /// Sign out locally (best-effort server Logout is caller's job first).
    pub fn clear(&self) -> Result<(), CoreError> {
        clear_inner(&*self.store, &self.key, &self.state)
    }

    /// Clear the local session without blocking the async/UI thread.
    pub async fn clear_async(&self) -> Result<(), CoreError> {
        let store = self.store.clone();
        let key = self.key.clone();
        let state = self.state.clone();
        spawn_blocking(move || clear_inner(&*store, &key, &state)).await
    }

    /// Current token (for realtime token minting/bearer metadata).
    pub fn token(&self) -> Option<String> {
        read_state(&self.state).session().map(|s| s.token.clone())
    }

    pub fn current_user(&self) -> Option<crate::proto::User> {
        // Only identity metadata goes back to UI; full User is populated by
        // GetMe. Session stores the stable user id.
        let guard = read_state(&self.state);
        let session = guard.session()?;
        Some(crate::proto::User {
            id: session.user_id.clone(),
            ..Default::default()
        })
    }

    pub fn snapshot(&self) -> SessionState {
        read_state(&self.state).clone()
    }

    pub fn is_signed_in(&self, now_ms: i64) -> bool {
        read_state(&self.state)
            .session()
            .is_some_and(|s| !s.is_expired(now_ms))
    }
}

fn read_state(state: &RwLock<SessionState>) -> std::sync::RwLockReadGuard<'_, SessionState> {
    state.read().unwrap_or_else(|e| e.into_inner())
}

fn write_state(state: &RwLock<SessionState>) -> std::sync::RwLockWriteGuard<'_, SessionState> {
    state.write().unwrap_or_else(|e| e.into_inner())
}

async fn spawn_blocking<T, F>(task: F) -> Result<T, CoreError>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, CoreError> + Send + 'static,
{
    tokio::task::spawn_blocking(task)
        .await
        .map_err(|e| CoreError::Config(format!("secret store task failed: {e}")))?
}

fn persist(store: &dyn SecretStore, key: &str, session: &StoredSession) -> Result<(), CoreError> {
    let json = serde_json::to_string(session)
        .map_err(|e| CoreError::Protocol(format!("serialize session: {e}")))?;
    store.set(key, &json).map_err(secret_error)
}

fn restore_inner(
    store: &dyn SecretStore,
    key: &str,
    state: &RwLock<SessionState>,
    now_ms: i64,
) -> Result<Option<StoredSession>, CoreError> {
    let raw = store.get(key).map_err(secret_error)?;
    let Some(raw) = raw else {
        return Ok(None);
    };
    let session: StoredSession = match serde_json::from_str(&raw) {
        Ok(session) => session,
        Err(_) => {
            clear_inner(store, key, state)?;
            return Ok(None);
        }
    };
    if session.token.is_empty() || session.is_expired(now_ms) {
        clear_inner(store, key, state)?;
        return Ok(None);
    }
    *write_state(state) = SessionState::SignedIn(session.clone());
    Ok(Some(session))
}

fn accept_grant_inner(
    store: &dyn SecretStore,
    key: &str,
    state: &RwLock<SessionState>,
    grant: &crate::proto::SessionGrant,
) -> Result<StoredSession, CoreError> {
    let session = StoredSession::from_grant(grant)?;
    persist(store, key, &session)?;
    *write_state(state) = SessionState::SignedIn(session.clone());
    Ok(session)
}

fn apply_refresh_inner(
    store: &dyn SecretStore,
    key: &str,
    state: &RwLock<SessionState>,
    token: String,
    expires_at_ms: i64,
) -> Result<StoredSession, CoreError> {
    if token.is_empty() {
        return Err(CoreError::Protocol("refreshed token is empty".into()));
    }
    let mut guard = write_state(state);
    let SessionState::SignedIn(current) = &mut *guard else {
        return Err(CoreError::Rpc {
            code: tonic::Code::Unauthenticated,
            message: "not signed in".into(),
            detail: None,
        });
    };
    // Persist the candidate before mutating in-memory state so a failed
    // keychain write cannot leave memory and disk diverged.
    let mut updated = current.clone();
    updated.token = token;
    updated.expires_at_ms = expires_at_ms;
    persist(store, key, &updated)?;
    *current = updated.clone();
    Ok(updated)
}

fn clear_inner(
    store: &dyn SecretStore,
    key: &str,
    state: &RwLock<SessionState>,
) -> Result<(), CoreError> {
    *write_state(state) = SessionState::SignedOut;
    store.delete(key).map_err(secret_error)?;
    Ok(())
}

fn secret_error(err: PlatformError) -> CoreError {
    CoreError::Config(format!("secret store: {err}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use chat_platform::MemorySecretStore;
    use prost_types::Timestamp;

    fn grant(token: &str, expires_s: i64) -> crate::proto::SessionGrant {
        crate::proto::SessionGrant {
            token: token.into(),
            session_id: "sess1".into(),
            expires_at: Some(Timestamp {
                seconds: expires_s,
                nanos: 0,
            }),
            user: Some(crate::proto::User {
                id: "u1".into(),
                ..Default::default()
            }),
            email_verified: true,
            ..Default::default()
        }
    }

    #[test]
    fn accepts_restores_refreshes_and_clears_session() {
        let mgr = SessionManager::new(Box::new(MemorySecretStore::new()));
        let saved = mgr.accept_grant(&grant("ct1_abc", 2_000)).unwrap();
        assert_eq!(saved.expires_at_ms, 2_000_000);
        assert!(mgr.is_signed_in(1_000_000));
        assert_eq!(mgr.token().as_deref(), Some("ct1_abc"));

        // A fresh manager restores from the same secret store.
        let store = MemorySecretStore::new();
        let first = SessionManager::new(Box::new(store));
        // Note: MemorySecretStore is moved into manager; persistence is
        // verified through the same manager's restore path below.
        first.accept_grant(&grant("ct1_restore", 2_000)).unwrap();
        let restored = first.restore(1_000_000).unwrap().unwrap();
        assert_eq!(restored.token, "ct1_restore");

        let refreshed = first.apply_refresh("ct1_new".into(), 3_000_000).unwrap();
        assert_eq!(refreshed.token, "ct1_new");
        assert_eq!(mgr_token(&first), Some("ct1_new".to_owned()));

        // Expired token is cleared on restore.
        assert!(first.restore(3_000_001).unwrap().is_none());
        assert_eq!(first.snapshot(), SessionState::SignedOut);
    }

    fn mgr_token(mgr: &SessionManager) -> Option<String> {
        mgr.token()
    }

    #[test]
    fn rejects_grant_without_token() {
        let mgr = SessionManager::new(Box::new(MemorySecretStore::new()));
        assert!(mgr.accept_grant(&grant("", 2_000)).is_err());
        assert_eq!(mgr.snapshot(), SessionState::SignedOut);
    }

    #[test]
    fn debug_redacts_token() {
        let stored = StoredSession::from_grant(&grant("ct1_super_secret", 2_000)).unwrap();
        let dbg = format!("{stored:?} {:?}", SessionState::SignedIn(stored.clone()));
        assert!(!dbg.contains("ct1_super_secret"));
        assert!(dbg.contains("has_token: true"));
        assert!(dbg.contains("token_len: 16"));
    }

    #[test]
    fn timestamp_saturates_instead_of_overflowing() {
        let ts = Timestamp {
            seconds: i64::MAX,
            nanos: 999_999_999,
        };
        assert_eq!(timestamp_ms(Some(&ts)), i64::MAX);
        let negative = Timestamp {
            seconds: 1,
            nanos: -5_000_000,
        };
        assert_eq!(timestamp_ms(Some(&negative)), 1000);
    }

    struct FailingSetStore {
        inner: MemorySecretStore,
        fail_set: std::sync::atomic::AtomicBool,
    }

    impl SecretStore for FailingSetStore {
        fn get(&self, key: &str) -> Result<Option<String>, PlatformError> {
            self.inner.get(key)
        }
        fn set(&self, key: &str, value: &str) -> Result<(), PlatformError> {
            if self.fail_set.load(std::sync::atomic::Ordering::SeqCst) {
                return Err(PlatformError::PermissionDenied("keychain locked"));
            }
            self.inner.set(key, value)
        }
        fn delete(&self, key: &str) -> Result<(), PlatformError> {
            self.inner.delete(key)
        }
    }

    #[test]
    fn failed_refresh_persist_keeps_previous_state() {
        let store = FailingSetStore {
            inner: MemorySecretStore::new(),
            fail_set: std::sync::atomic::AtomicBool::new(false),
        };
        let mgr = SessionManager::new(Box::new(store));
        mgr.accept_grant(&grant("ct1_old", 2_000)).unwrap();
        assert!(mgr.apply_refresh("ct1_new".into(), 3_000_000).is_ok());
        assert_eq!(mgr.token().as_deref(), Some("ct1_new"));

        // Fail future writes via a store that rejects them.
        let failing = FailingSetStore {
            inner: MemorySecretStore::new(),
            fail_set: std::sync::atomic::AtomicBool::new(true),
        };
        let mgr = SessionManager::new(Box::new(failing));
        assert!(mgr.accept_grant(&grant("ct1_old", 2_000)).is_err());
        assert_eq!(mgr.snapshot(), SessionState::SignedOut);

        // Apply refresh twice through a working store, then check persist
        // failure path using a store that fails after the first set.
        struct FailAfterFirst {
            inner: MemorySecretStore,
            sets: std::sync::atomic::AtomicUsize,
        }
        impl SecretStore for FailAfterFirst {
            fn get(&self, key: &str) -> Result<Option<String>, PlatformError> {
                self.inner.get(key)
            }
            fn set(&self, key: &str, value: &str) -> Result<(), PlatformError> {
                if self.sets.fetch_add(1, std::sync::atomic::Ordering::SeqCst) >= 1 {
                    return Err(PlatformError::Storage("locked".into()));
                }
                self.inner.set(key, value)
            }
            fn delete(&self, key: &str) -> Result<(), PlatformError> {
                self.inner.delete(key)
            }
        }
        let mgr = SessionManager::new(Box::new(FailAfterFirst {
            inner: MemorySecretStore::new(),
            sets: std::sync::atomic::AtomicUsize::new(0),
        }));
        mgr.accept_grant(&grant("ct1_old", 2_000)).unwrap();
        assert!(mgr.apply_refresh("ct1_new".into(), 3_000_000).is_err());
        assert_eq!(mgr.token().as_deref(), Some("ct1_old"));
    }

    #[tokio::test]
    async fn async_session_methods_round_trip() {
        let mgr = SessionManager::new(Box::new(MemorySecretStore::new()));
        mgr.accept_grant_async(grant("ct1_async", 2_000))
            .await
            .unwrap();
        let restored = mgr.restore_async(1_000_000).await.unwrap().unwrap();
        assert_eq!(restored.token, "ct1_async");
        mgr.apply_refresh_async("ct1_async2".into(), 3_000_000)
            .await
            .unwrap();
        assert_eq!(mgr.token().as_deref(), Some("ct1_async2"));
        mgr.clear_async().await.unwrap();
        assert_eq!(mgr.snapshot(), SessionState::SignedOut);
    }
}
