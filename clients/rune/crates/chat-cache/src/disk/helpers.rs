use std::collections::HashMap;
use std::fs;
use std::path::Path;

use redb::{CompactionMode, Database, ReadableDatabase, ReadableTable, TableError};

use crate::error::CacheError;

use super::cache::{DiskCache, ParsedIndex};
use super::config::{CacheConfig, CorruptionPolicy, PruneReport};
use super::kind::CacheKind;
use super::{BLOBS, DB_CORRUPT_FILE, INDEX, METAS, ROOMS};

// ---------- redb helpers ----------

pub(super) fn open_database(path: &Path, config: &CacheConfig) -> Result<Database, CacheError> {
    let mut builder = redb::Builder::new();
    builder.set_cache_size(config.cache_size_bytes);
    // Detect external corruption/truncation as an error instead of trusting
    // the file (redb's default open may panic on tampered files).
    builder.set_check_integrity_on_open(true);
    builder
        .create(path)
        .map_err(|err| map_redb(redb::Error::from(err)))
}

pub(super) fn map_redb(err: impl Into<redb::Error>) -> CacheError {
    let err: redb::Error = err.into();
    match &err {
        redb::Error::Corrupted(_) => CacheError::Corrupt("redb database is corrupted"),
        // redb reports "not a redb database"/header mismatch as InvalidData and
        // a truncated header as UnexpectedEof (with std enabled).
        redb::Error::Io(io)
            if matches!(
                io.kind(),
                std::io::ErrorKind::InvalidData | std::io::ErrorKind::UnexpectedEof
            ) =>
        {
            CacheError::Corrupt("cache database is not a valid redb file")
        }
        redb::Error::UpgradeRequired(_) => {
            CacheError::Backend(format!("unsupported cache database format: {err}"))
        }
        redb::Error::DatabaseAlreadyOpen => {
            CacheError::Backend("cache database is already open in another process".into())
        }
        _ => CacheError::Backend(err.to_string()),
    }
}

pub(super) fn handle_corrupt_db(
    root: &Path,
    db_path: &Path,
    policy: CorruptionPolicy,
) -> Result<(), CacheError> {
    match policy {
        CorruptionPolicy::Quarantine => {
            let quarantine = root.join(DB_CORRUPT_FILE);
            remove_file_if_exists(&quarantine)?;
            match fs::rename(db_path, &quarantine) {
                Ok(()) => {}
                Err(_) => {
                    fs::copy(db_path, &quarantine)?;
                    remove_file_if_exists(db_path)?;
                }
            }
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let _ = fs::set_permissions(&quarantine, fs::Permissions::from_mode(0o600));
            }
        }
        CorruptionPolicy::Delete => {
            remove_file_if_exists(db_path)?;
            // Delete policy also discards any earlier quarantine copy.
            remove_file_if_exists(&root.join(DB_CORRUPT_FILE))?;
        }
    }
    Ok(())
}

pub(super) fn file_size(path: &Path) -> u64 {
    fs::metadata(path).map(|m| m.len()).unwrap_or(0)
}

fn remove_file_if_exists(path: &Path) -> Result<(), CacheError> {
    match fs::remove_file(path) {
        Ok(()) => {}
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
        Err(err) => return Err(err.into()),
    }
    Ok(())
}

/// Parse an index row: key is `"<kind>:<key>"`, value is 16 bytes LE
/// `seq (u64) || payload_len (u64)`.
fn parse_index_row(ikey: &str, value: &[u8]) -> Option<(ParsedIndex, u64)> {
    let (prefix, key) = ikey.split_once(':')?;
    let kind = CacheKind::from_prefix(prefix)?;
    if value.len() != 16 {
        return None;
    }
    let seq = u64::from_le_bytes(value[..8].try_into().ok()?);
    let len = u64::from_le_bytes(value[8..16].try_into().ok()?);
    Some((
        ParsedIndex {
            ikey: ikey.to_owned(),
            kind,
            key: key.to_owned(),
            stored_seq: seq,
        },
        len,
    ))
}

pub(super) fn index_value(seq: u64, len: u64) -> [u8; 16] {
    let mut value = [0u8; 16];
    value[..8].copy_from_slice(&seq.to_le_bytes());
    value[8..].copy_from_slice(&len.to_le_bytes());
    value
}

/// Read all valid index rows with their payload byte lengths.
pub(super) fn read_index_entries(db: &Database) -> Result<Vec<(ParsedIndex, u64)>, CacheError> {
    let read_txn = db.begin_read().map_err(map_redb)?;
    let table = match read_txn.open_table(INDEX) {
        Ok(table) => table,
        Err(TableError::TableDoesNotExist(_)) => return Ok(Vec::new()),
        Err(err) => return Err(map_redb(err)),
    };
    let mut entries = Vec::new();
    for row in table.iter().map_err(map_redb)? {
        let (key, value) = row.map_err(map_redb)?;
        if let Some(parsed) = parse_index_row(key.value(), value.value()) {
            entries.push(parsed);
        }
    }
    Ok(entries)
}

/// Enforce logical quota + per-category counts inside `write_txn`.
///
/// Reads the index table, selects victims by effective recency (max of
/// write sequence and in-memory read clock), removes their payload + index
/// rows (and metadata of evicted rooms), and returns the report plus the
/// removed index keys so the caller can prune the read-recency map after
/// commit. `protect` is the index key of the entry just written.
pub(super) fn enforce_quota_in_txn(
    write_txn: &redb::WriteTransaction,
    protect: Option<&str>,
    reads: &HashMap<String, u64>,
    config: &CacheConfig,
) -> Result<(PruneReport, Vec<String>), CacheError> {
    let mut report = PruneReport::default();
    let mut removed_keys = Vec::new();

    let mut entries: Vec<(ParsedIndex, u64, u64)> = {
        let index = write_txn.open_table(INDEX).map_err(map_redb)?;
        let mut out = Vec::new();
        for row in index.iter().map_err(map_redb)? {
            let (key, value) = row.map_err(map_redb)?;
            let Some((parsed, bytes)) = parse_index_row(key.value(), value.value()) else {
                continue;
            };
            let seq = reads
                .get(&parsed.ikey)
                .copied()
                .unwrap_or(parsed.stored_seq);
            out.push((parsed, bytes, seq));
        }
        out
    };

    let mut rooms = write_txn.open_table(ROOMS).map_err(map_redb)?;
    let mut metas = write_txn.open_table(METAS).map_err(map_redb)?;
    let mut blobs = write_txn.open_table(BLOBS).map_err(map_redb)?;
    let mut index = write_txn.open_table(INDEX).map_err(map_redb)?;

    let mut total: u64 = entries.iter().map(|(_, bytes, _)| *bytes).sum();
    let mut counts = [
        entries
            .iter()
            .filter(|(e, _, _)| e.kind == CacheKind::Room)
            .count(),
        entries
            .iter()
            .filter(|(e, _, _)| e.kind == CacheKind::Meta)
            .count(),
        entries
            .iter()
            .filter(|(e, _, _)| e.kind == CacheKind::Blob)
            .count(),
    ];
    let kind_index = |kind: CacheKind| match kind {
        CacheKind::Room => 0,
        CacheKind::Meta => 1,
        CacheKind::Blob => 2,
    };

    loop {
        let over_bytes = total > config.max_bytes;
        let over = [
            over_bytes || counts[0] > config.max_rooms,
            over_bytes || counts[1] > config.max_rooms,
            over_bytes || counts[2] > config.max_rooms,
        ];
        if !over.iter().any(|x| *x) {
            break;
        }
        let victim = entries
            .iter()
            .enumerate()
            .filter(|(_, (entry, _, _))| {
                over[kind_index(entry.kind)] && protect != Some(entry.ikey.as_str())
            })
            .min_by_key(|(_, (entry, _, seq))| (*seq, entry.ikey.as_str()))
            .map(|(idx, _)| idx);
        let Some(idx) = victim else {
            break;
        };
        let (entry, bytes, _) = entries.swap_remove(idx);
        match entry.kind {
            CacheKind::Room => {
                rooms.remove(entry.key.as_str()).map_err(map_redb)?;
                report.removed_rooms += 1;
            }
            CacheKind::Meta => {
                metas.remove(entry.key.as_str()).map_err(map_redb)?;
                report.removed_metas += 1;
            }
            CacheKind::Blob => {
                blobs.remove(entry.key.as_str()).map_err(map_redb)?;
                report.removed_blobs += 1;
            }
        }
        index.remove(entry.ikey.as_str()).map_err(map_redb)?;
        counts[kind_index(entry.kind)] -= 1;
        total = total.saturating_sub(bytes);
        report.removed_bytes += bytes;
        removed_keys.push(entry.ikey.clone());

        // Evicting a room page also drops its metadata row (if present),
        // unless that metadata row is the entry just written (protected).
        if entry.kind == CacheKind::Room {
            let meta_ikey = DiskCache::index_key(CacheKind::Meta, &entry.key);
            if protect != Some(meta_ikey.as_str())
                && let Some(pos) = entries.iter().position(|(e, _, _)| e.ikey == meta_ikey)
            {
                let (meta_entry, meta_bytes, _) = entries.swap_remove(pos);
                metas.remove(meta_entry.key.as_str()).map_err(map_redb)?;
                index.remove(meta_entry.ikey.as_str()).map_err(map_redb)?;
                counts[1] -= 1;
                total = total.saturating_sub(meta_bytes);
                report.removed_metas += 1;
                report.removed_bytes += meta_bytes;
                removed_keys.push(meta_entry.ikey);
            }
        }
    }
    Ok((report, removed_keys))
}

pub(super) fn maybe_compact(
    db: &mut Database,
    db_path: &Path,
    config: &CacheConfig,
) -> Result<bool, CacheError> {
    // redb keeps two COW regions, so a full database file is roughly 2x its
    // live payload. Compact once the file exceeds that plus headroom.
    let slack = (config.max_bytes / 4).max(512 * 1024);
    let target = config.max_bytes.saturating_mul(2).saturating_add(slack);
    if file_size(db_path) <= target {
        return Ok(false);
    }
    let mut compacted_any = false;
    for _ in 0..4 {
        let did = db
            .compact(CompactionMode::Maximum)
            .map_err(|err| map_redb(redb::Error::from(err)))?;
        compacted_any |= did;
        if !did || file_size(db_path) <= target {
            break;
        }
    }
    Ok(compacted_any)
}

// ---------- Filesystem helpers ----------

#[cfg(unix)]
pub(super) fn ensure_private_dir(path: &Path) -> std::io::Result<()> {
    use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
    if let Some(parent) = path.parent()
        && !parent.as_os_str().is_empty()
        && !parent.exists()
    {
        fs::create_dir_all(parent)?;
    }
    let mut builder = fs::DirBuilder::new();
    builder.mode(0o700);
    match builder.create(path) {
        Ok(()) => {}
        Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => {}
        Err(err) => return Err(err),
    }
    let metadata = fs::symlink_metadata(path)?;
    if !metadata.is_dir() {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "cache path exists but is not a directory",
        ));
    }
    fs::set_permissions(path, fs::Permissions::from_mode(0o700))?;
    Ok(())
}

#[cfg(not(unix))]
pub(super) fn ensure_private_dir(path: &Path) -> std::io::Result<()> {
    if path.exists() {
        let metadata = fs::symlink_metadata(path)?;
        if !metadata.is_dir() {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidInput,
                "cache path exists but is not a directory",
            ));
        }
    } else {
        fs::create_dir_all(path)?;
    }
    Ok(())
}
