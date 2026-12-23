use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use redb::Database;

use crate::error::CacheError;

use super::config::CacheConfig;
use super::helpers::{ensure_private_dir, handle_corrupt_db, open_database};
use super::kind::CacheKind;
use super::{DB_FILE, LOCK_FILE_NAME};

#[derive(Debug, Clone)]
pub(super) struct ParsedIndex {
    pub(super) ikey: String,
    pub(super) kind: CacheKind,
    pub(super) key: String,
    pub(super) stored_seq: u64,
}

pub(super) struct Inner {
    pub(super) db: Database,
    pub(super) clock: u64,
    /// In-memory read recency overlay (`index_key -> clock`), bounded by the
    /// number of cached entries. Avoids a redb write commit on every read.
    pub(super) reads: HashMap<String, u64>,
}

/// Thread- and process-safe bounded disk cache for cold client data.
///
/// One redb database per cache root; all methods take `&self`. Threads share
/// a `DiskCache` (serialized internally via a mutex); redb's
/// `ExclusiveWriter` lock mode rejects a second writer handle for the same
/// file (`CacheError::Backend`). Payloads are read from the database per call;
/// the redb page cache is bounded by `CacheConfig::cache_size_bytes` (default
/// 2 MiB, not redb's 1 GiB default), so cold reads cannot grow RSS unboundedly.
pub struct DiskCache {
    pub(super) root: PathBuf,
    pub(super) db_path: PathBuf,
    pub(super) config: CacheConfig,
    pub(super) inner: Mutex<Inner>,
}

impl std::fmt::Debug for DiskCache {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("DiskCache")
            .field("root", &self.root)
            .field("config", &self.config)
            .finish_non_exhaustive()
    }
}

impl DiskCache {
    /// Open (creating if needed) the cache at `root` with default bounds.
    pub fn open(root: impl Into<PathBuf>) -> Result<Self, CacheError> {
        Self::open_with_config(root, CacheConfig::default())
    }

    /// Open the cache with explicit bounds. Creates the schema if missing,
    /// loads the size index from disk and enforces the quota once.
    ///
    /// If the database file is unreadable/corrupt (detected by redb's
    /// integrity check on open), it is quarantined or deleted per
    /// `config.on_corrupt` and a fresh database is created.
    pub fn open_with_config(
        root: impl Into<PathBuf>,
        config: CacheConfig,
    ) -> Result<Self, CacheError> {
        config.validate()?;
        let root = root.into();
        ensure_private_dir(&root)?;
        let db_path = root.join(DB_FILE);
        // Remove the lock file left by the pre-redb custom engine. Safe: no
        // custom-engine instance exists in this process, and redb locks
        // cache.redb itself.
        let _ = fs::remove_file(root.join(LOCK_FILE_NAME));

        let db = match open_database(&db_path, &config) {
            Ok(db) => db,
            Err(CacheError::Corrupt(reason)) => {
                let is_regular = fs::symlink_metadata(&db_path)
                    .map(|m| m.file_type().is_file())
                    .unwrap_or(false);
                if !is_regular {
                    return Err(CacheError::Corrupt(reason));
                }
                handle_corrupt_db(&root, &db_path, config.on_corrupt)?;
                open_database(&db_path, &config)?
            }
            Err(err) => return Err(err),
        };
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&db_path, fs::Permissions::from_mode(0o600))?;
        }
        let cache = Self {
            root,
            db_path,
            config,
            inner: Mutex::new(Inner {
                db,
                clock: 0,
                reads: HashMap::new(),
            }),
        };
        cache.init_schema()?;
        cache.prune()?;
        Ok(cache)
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn config(&self) -> &CacheConfig {
        &self.config
    }

    /// Path of the single redb database file (`<root>/cache.redb`).
    pub fn database_path(&self) -> &Path {
        &self.db_path
    }

    pub(super) fn lock_inner(&self) -> Result<std::sync::MutexGuard<'_, Inner>, CacheError> {
        self.inner.lock().map_err(|_| CacheError::LockPoisoned)
    }
}
