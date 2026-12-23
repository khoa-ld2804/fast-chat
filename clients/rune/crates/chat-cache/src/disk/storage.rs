use crate::codec::validate_key;
use crate::error::CacheError;

use super::cache::{DiskCache, Inner};
use super::helpers::{enforce_quota_in_txn, index_value, map_redb};
use super::kind::CacheKind;
use super::{BLOBS, INDEX, METAS, ROOMS};

impl DiskCache {
    pub(super) fn check_entry_size(&self, len: u64) -> Result<(), CacheError> {
        if len > self.config.max_entry_bytes {
            return Err(CacheError::TooLarge {
                actual: len as usize,
                limit: self.config.max_entry_bytes as usize,
            });
        }
        if len > self.config.max_bytes {
            return Err(CacheError::TooLarge {
                actual: len as usize,
                limit: self.config.max_bytes as usize,
            });
        }
        Ok(())
    }

    pub(super) fn index_key(kind: CacheKind, key: &str) -> String {
        format!("{}:{key}", kind.prefix())
    }

    pub(super) fn touch_read(&self, kind: CacheKind, key: &str) {
        if let Ok(mut inner) = self.inner.lock() {
            inner.clock = inner.clock.wrapping_add(1);
            let seq = inner.clock;
            inner.reads.insert(Self::index_key(kind, key), seq);
        }
    }

    pub(super) fn store_payload(
        &self,
        kind: CacheKind,
        key: &str,
        bytes: Vec<u8>,
    ) -> Result<(), CacheError> {
        validate_key(kind.key_label(), key)?;
        let len = bytes.len() as u64;
        self.check_entry_size(len)?;
        let mut inner = self.lock_inner()?;
        inner.clock = inner.clock.wrapping_add(1);
        let seq = inner.clock;
        let ikey = Self::index_key(kind, key);
        let idx_value = index_value(seq, len);
        let write_txn = inner.db.begin_write().map_err(map_redb)?;
        {
            let mut table = write_txn.open_table(kind.table()).map_err(map_redb)?;
            table.insert(key, bytes.as_slice()).map_err(map_redb)?;
        }
        {
            let mut index = write_txn.open_table(INDEX).map_err(map_redb)?;
            index
                .insert(ikey.as_str(), &idx_value[..])
                .map_err(map_redb)?;
        }
        let (_report, removed_index_keys) =
            enforce_quota_in_txn(&write_txn, Some(&ikey), &inner.reads, &self.config)?;
        write_txn.commit().map_err(map_redb)?;
        inner.reads.remove(&ikey);
        for removed in removed_index_keys {
            inner.reads.remove(&removed);
        }
        Ok(())
    }

    pub(super) fn remove_payload_locked(
        &self,
        inner: &mut Inner,
        kind: CacheKind,
        key: &str,
    ) -> Result<bool, CacheError> {
        let ikey = Self::index_key(kind, key);
        let write_txn = inner.db.begin_write().map_err(map_redb)?;
        let existed = {
            let mut table = write_txn.open_table(kind.table()).map_err(map_redb)?;
            let removed = table.remove(key).map_err(map_redb)?.is_some();
            let mut index = write_txn.open_table(INDEX).map_err(map_redb)?;
            let indexed = index.remove(ikey.as_str()).map_err(map_redb)?.is_some();
            removed || indexed
        };
        write_txn.commit().map_err(map_redb)?;
        inner.reads.remove(&ikey);
        Ok(existed)
    }

    /// Best-effort removal of an invalid payload and its index row.
    pub(super) fn drop_invalid_payload(
        &self,
        kind: CacheKind,
        key: &str,
    ) -> Result<(), CacheError> {
        let mut inner = self.lock_inner()?;
        self.remove_payload_locked(&mut inner, kind, key)?;
        Ok(())
    }

    pub(super) fn init_schema(&self) -> Result<(), CacheError> {
        let inner = self.lock_inner()?;
        let write_txn = inner.db.begin_write().map_err(map_redb)?;
        {
            write_txn.open_table(ROOMS).map_err(map_redb)?;
            write_txn.open_table(METAS).map_err(map_redb)?;
            write_txn.open_table(BLOBS).map_err(map_redb)?;
            write_txn.open_table(INDEX).map_err(map_redb)?;
        }
        write_txn.commit().map_err(map_redb)?;
        Ok(())
    }
}
