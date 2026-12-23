use redb::TableDefinition;

use super::{BLOBS, METAS, ROOMS};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum CacheKind {
    Room,
    Meta,
    Blob,
}

impl CacheKind {
    pub(super) fn key_label(self) -> &'static str {
        match self {
            Self::Room | Self::Meta => "room_id",
            Self::Blob => "blob key",
        }
    }

    pub(super) fn prefix(self) -> &'static str {
        match self {
            Self::Room => "rooms",
            Self::Meta => "meta",
            Self::Blob => "blobs",
        }
    }

    pub(super) fn from_prefix(prefix: &str) -> Option<Self> {
        match prefix {
            "rooms" => Some(Self::Room),
            "meta" => Some(Self::Meta),
            "blobs" => Some(Self::Blob),
            _ => None,
        }
    }

    pub(super) fn table(self) -> TableDefinition<'static, &'static str, &'static [u8]> {
        match self {
            Self::Room => ROOMS,
            Self::Meta => METAS,
            Self::Blob => BLOBS,
        }
    }
}
