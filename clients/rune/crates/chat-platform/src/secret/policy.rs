/// Policy for environments where the OS keyring is unavailable.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SecretFallback {
    /// Default: surface keychain/keyring errors; never persist secrets in a
    /// plaintext state file.
    Deny,
    /// Explicit opt-in for local dev/headless runs: fall back to a user-only
    /// (0600) state file when the OS keyring fails.
    FileForDev,
}
