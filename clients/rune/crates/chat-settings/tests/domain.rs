//! Settings domain tests: themes, i18n, persistence, wire contract,
//! push, shortcuts, navigation, validation and storage.

use std::time::{SystemTime, UNIX_EPOCH};

use chat_core::{AppConfig, ChatRpc, CoreError, ErrorInfo};
use chat_settings::*;
use chat_ui::theme::ChatTokens;

#[path = "domain/i18n.rs"]
mod i18n;
#[path = "domain/navigation.rs"]
mod navigation;
#[path = "domain/persistence.rs"]
mod persistence;
#[path = "domain/push.rs"]
mod push;
#[path = "domain/storage.rs"]
mod storage;
#[path = "domain/themes.rs"]
mod themes;
#[path = "domain/validation.rs"]
mod validation;
#[path = "domain/wire_sync.rs"]
mod wire_sync;
