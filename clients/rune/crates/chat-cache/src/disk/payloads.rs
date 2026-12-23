use redb::{ReadableDatabase, ReadableTable, TableError};

use crate::codec::{self, decode_meta, decode_room, encode_meta, encode_room, validate_key};
use crate::codec::{RoomSnapshot, StoredRoomMeta};
use crate::error::CacheError;

use super::cache::DiskCache;
use super::helpers::map_redb;
use super::kind::CacheKind;
use super::{BLOBS, METAS, ROOMS};

impl DiskCache {
    // ---------- Room message pages ----------

    /// Persist a cold room page + metadata, replacing any existing entry.
    /// Enforces `max_entry_bytes` and the overall quota (evicting least
    /// recently used entries, never the entry just written).
    pub fn store_room(&self, snapshot: &RoomSnapshot) -> Result<(), CacheError> {
        if snapshot.messages.len() > self.config.max_messages_per_room {
            return Err(CacheError::InvalidInput(
                "room snapshot exceeds max_messages_per_room",
            ));
        }
        let bytes = encode_room(snapshot)?;
        self.store_payload(CacheKind::Room, &snapshot.room_id, bytes)
    }

    /// Load a room page from the database (cold path). Returns `Ok(None)` on
    /// a miss.
    ///
    /// An invalid payload is removed from the cache and reported as
    /// `Err(CacheError::Corrupt(_))`; callers can treat any `Err` as a cache
    /// miss and refetch history. A successful load refreshes the entry's
    /// in-memory LRU recency.
    pub fn get_room(&self, room_id: &str) -> Result<Option<RoomSnapshot>, CacheError> {
        validate_key("room_id", room_id)?;
        let bytes = {
            let inner = self.lock_inner()?;
            let read_txn = inner.db.begin_read().map_err(map_redb)?;
            let table = match read_txn.open_table(ROOMS) {
                Ok(table) => table,
                Err(TableError::TableDoesNotExist(_)) => return Ok(None),
                Err(err) => return Err(map_redb(err)),
            };
            let Some(guard) = table.get(room_id).map_err(map_redb)? else {
                return Ok(None);
            };
            guard.value().to_vec()
        };
        if bytes.len() as u64 > self.config.max_entry_bytes {
            let _ = self.drop_invalid_payload(CacheKind::Room, room_id);
            return Err(CacheError::Corrupt("entry exceeds configured size limit"));
        }
        match decode_room(&bytes, room_id, self.config.max_messages_per_room) {
            Ok(snapshot) => {
                self.touch_read(CacheKind::Room, room_id);
                Ok(Some(snapshot))
            }
            Err(err @ CacheError::Corrupt(_)) => {
                let _ = self.drop_invalid_payload(CacheKind::Room, room_id);
                Err(err)
            }
            Err(err) => Err(err),
        }
    }

    /// Remove a room's cached message page and metadata (room deleted/left).
    pub fn remove_room(&self, room_id: &str) -> Result<bool, CacheError> {
        validate_key("room_id", room_id)?;
        let mut inner = self.lock_inner()?;
        let room_removed = self.remove_payload_locked(&mut inner, CacheKind::Room, room_id)?;
        let meta_removed = self.remove_payload_locked(&mut inner, CacheKind::Meta, room_id)?;
        Ok(room_removed || meta_removed)
    }

    // ---------- Per-room sequence / read metadata ----------

    /// Persist small per-room metadata (`last_seq`, `read_seq`) without
    /// messages, so boot/offline unread state survives cold eviction.
    pub fn save_meta(&self, meta: &StoredRoomMeta) -> Result<(), CacheError> {
        let bytes = encode_meta(meta)?;
        self.store_payload(CacheKind::Meta, &meta.room_id, bytes)
    }

    /// Load one room's metadata. Returns `Ok(None)` on a miss; invalid
    /// payloads are removed and surfaced as `Err(CacheError::Corrupt(_))`.
    pub fn load_meta(&self, room_id: &str) -> Result<Option<StoredRoomMeta>, CacheError> {
        validate_key("room_id", room_id)?;
        let bytes = {
            let inner = self.lock_inner()?;
            let read_txn = inner.db.begin_read().map_err(map_redb)?;
            let table = match read_txn.open_table(METAS) {
                Ok(table) => table,
                Err(TableError::TableDoesNotExist(_)) => return Ok(None),
                Err(err) => return Err(map_redb(err)),
            };
            let Some(guard) = table.get(room_id).map_err(map_redb)? else {
                return Ok(None);
            };
            guard.value().to_vec()
        };
        if bytes.len() > codec::MAX_META_ENTRY_BYTES {
            let _ = self.drop_invalid_payload(CacheKind::Meta, room_id);
            return Err(CacheError::Corrupt("metadata entry exceeds size limit"));
        }
        match decode_meta(&bytes, room_id) {
            Ok(meta) => {
                self.touch_read(CacheKind::Meta, room_id);
                Ok(Some(meta))
            }
            Err(err @ CacheError::Corrupt(_)) => {
                let _ = self.drop_invalid_payload(CacheKind::Meta, room_id);
                Err(err)
            }
            Err(err) => Err(err),
        }
    }

    /// Load all room metadata records sorted by room id, skipping/removing
    /// invalid entries.
    pub fn all_meta(&self) -> Result<Vec<StoredRoomMeta>, CacheError> {
        let (records, bad) = {
            let inner = self.lock_inner()?;
            let read_txn = inner.db.begin_read().map_err(map_redb)?;
            let table = match read_txn.open_table(METAS) {
                Ok(table) => table,
                Err(TableError::TableDoesNotExist(_)) => return Ok(Vec::new()),
                Err(err) => return Err(map_redb(err)),
            };
            let mut records = Vec::new();
            let mut bad = Vec::new();
            for row in table.iter().map_err(map_redb)? {
                let (key, value) = row.map_err(map_redb)?;
                let key = key.value().to_owned();
                if let Ok(meta) = decode_meta(value.value(), &key) {
                    records.push(meta);
                } else {
                    bad.push(key);
                }
            }
            (records, bad)
        };
        for key in bad {
            let _ = self.drop_invalid_payload(CacheKind::Meta, &key);
        }
        Ok(records)
    }

    /// Remove a room's metadata record.
    pub fn remove_meta(&self, room_id: &str) -> Result<bool, CacheError> {
        validate_key("room_id", room_id)?;
        let mut inner = self.lock_inner()?;
        self.remove_payload_locked(&mut inner, CacheKind::Meta, room_id)
    }

    // ---------- Generic cold blobs ----------

    /// Store an opaque cold snapshot (document, forum page, project list,
    /// search corpus, ...). Callers must not store secrets/tokens.
    pub fn put_blob(&self, key: &str, payload: &[u8]) -> Result<(), CacheError> {
        validate_key("blob key", key)?;
        self.check_entry_size(payload.len() as u64)?;
        self.store_payload(CacheKind::Blob, key, payload.to_vec())
    }

    /// Load a blob. Returns `Ok(None)` on a miss; invalid payloads are
    /// removed and return `Err(CacheError::Corrupt(_))`.
    pub fn get_blob(&self, key: &str) -> Result<Option<Vec<u8>>, CacheError> {
        validate_key("blob key", key)?;
        let bytes = {
            let inner = self.lock_inner()?;
            let read_txn = inner.db.begin_read().map_err(map_redb)?;
            let table = match read_txn.open_table(BLOBS) {
                Ok(table) => table,
                Err(TableError::TableDoesNotExist(_)) => return Ok(None),
                Err(err) => return Err(map_redb(err)),
            };
            let Some(guard) = table.get(key).map_err(map_redb)? else {
                return Ok(None);
            };
            guard.value().to_vec()
        };
        if bytes.len() as u64 > self.config.max_entry_bytes {
            let _ = self.drop_invalid_payload(CacheKind::Blob, key);
            return Err(CacheError::Corrupt("entry exceeds configured size limit"));
        }
        self.touch_read(CacheKind::Blob, key);
        Ok(Some(bytes))
    }

    /// Remove one blob; returns whether an entry existed.
    pub fn remove_blob(&self, key: &str) -> Result<bool, CacheError> {
        validate_key("blob key", key)?;
        let mut inner = self.lock_inner()?;
        self.remove_payload_locked(&mut inner, CacheKind::Blob, key)
    }
}
