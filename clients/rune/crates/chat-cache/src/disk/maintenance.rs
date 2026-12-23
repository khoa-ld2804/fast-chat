use std::fs;

use redb::CompactionMode;

use crate::error::CacheError;

use super::cache::DiskCache;
use super::helpers::{
    enforce_quota_in_txn, file_size, map_redb, maybe_compact, read_index_entries,
};
use super::kind::CacheKind;
use super::{BLOBS, CacheUsage, DB_CORRUPT_FILE, INDEX, METAS, PruneReport, ROOMS};

impl DiskCache {
    // ---------- Accounting / maintenance ----------

    /// Current logical bytes and entry counts vs quota, plus physical DB
    /// file size.
    pub fn usage(&self) -> Result<CacheUsage, CacheError> {
        let inner = self.lock_inner()?;
        let entries = read_index_entries(&inner.db)?;
        let mut usage = CacheUsage {
            max_bytes: self.config.max_bytes,
            db_file_bytes: file_size(&self.db_path),
            ..CacheUsage::default()
        };
        for (entry, bytes) in entries {
            usage.total_bytes = usage.total_bytes.saturating_add(bytes);
            match entry.kind {
                CacheKind::Room => {
                    usage.room_entries += 1;
                    usage.room_bytes = usage.room_bytes.saturating_add(bytes);
                }
                CacheKind::Meta => {
                    usage.meta_entries += 1;
                    usage.meta_bytes = usage.meta_bytes.saturating_add(bytes);
                }
                CacheKind::Blob => {
                    usage.blob_entries += 1;
                    usage.blob_bytes = usage.blob_bytes.saturating_add(bytes);
                }
            }
        }
        Ok(usage)
    }

    /// Enforce quota and per-category count caps now, evicting least recently
    /// used entries first, then compact the redb file if it grew past roughly
    /// twice the logical quota plus headroom (redb keeps two COW regions, so
    /// its steady-state file is about 2x live payload). Normally called
    /// automatically after each write and on open; exposed for manual reclaim
    /// after heavy churn.
    pub fn prune(&self) -> Result<PruneReport, CacheError> {
        let mut inner = self.lock_inner()?;
        let write_txn = inner.db.begin_write().map_err(map_redb)?;
        let (report, removed_index_keys) =
            enforce_quota_in_txn(&write_txn, None, &inner.reads, &self.config)?;
        write_txn.commit().map_err(map_redb)?;
        for key in removed_index_keys {
            inner.reads.remove(&key);
        }
        let _ = maybe_compact(&mut inner.db, &self.db_path, &self.config)?;
        Ok(report)
    }

    /// Compact the redb file now (reclaims free pages left by overwrites /
    /// evictions). Returns whether redb performed a compaction pass.
    pub fn compact(&self) -> Result<bool, CacheError> {
        let mut inner = self.lock_inner()?;
        inner
            .db
            .compact(CompactionMode::Balanced)
            .map_err(|err| map_redb(redb::Error::from(err)))
    }

    /// Remove every cached room/meta/blob. The database file and schema remain
    /// and the cache stays usable.
    pub fn clear(&self) -> Result<(), CacheError> {
        let mut inner = self.lock_inner()?;
        let write_txn = inner.db.begin_write().map_err(map_redb)?;
        {
            let mut table = write_txn.open_table(ROOMS).map_err(map_redb)?;
            table.retain(|_, _| false).map_err(map_redb)?;
            let mut table = write_txn.open_table(METAS).map_err(map_redb)?;
            table.retain(|_, _| false).map_err(map_redb)?;
            let mut table = write_txn.open_table(BLOBS).map_err(map_redb)?;
            table.retain(|_, _| false).map_err(map_redb)?;
            let mut table = write_txn.open_table(INDEX).map_err(map_redb)?;
            table.retain(|_, _| false).map_err(map_redb)?;
        }
        write_txn.commit().map_err(map_redb)?;
        inner.reads.clear();
        // Quarantined database copies are outside the live cache; clear those
        // too so logout removes all cached user content.
        let _ = fs::remove_file(self.root.join(DB_CORRUPT_FILE));
        Ok(())
    }
}
