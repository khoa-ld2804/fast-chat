//! Top-level shell navigation enums shared by the real app (`src/app/`).
//!
//! The old deterministic demo shell (`AppState` / `view`) was removed: the
//! product app lives at the workspace root and composes feature crates over
//! the `kit` components.

/// Top-level destinations in the shell navigation.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Screen {
    Chats,
    Projects,
    Documents,
    Settings,
}

impl Screen {
    pub const ALL: [Screen; 4] = [
        Screen::Chats,
        Screen::Projects,
        Screen::Documents,
        Screen::Settings,
    ];

    pub const fn key(self) -> &'static str {
        match self {
            Screen::Chats => "chats",
            Screen::Projects => "projects",
            Screen::Documents => "documents",
            Screen::Settings => "settings",
        }
    }

    pub const fn label(self) -> &'static str {
        match self {
            Screen::Chats => "Chats",
            Screen::Projects => "Projects",
            Screen::Documents => "Docs",
            Screen::Settings => "Settings",
        }
    }
}

/// Wire connection state shown in the shell header.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ConnectionState {
    Online,
    Connecting,
    Offline,
}

impl ConnectionState {
    pub fn label(self) -> &'static str {
        match self {
            ConnectionState::Online => "Online",
            ConnectionState::Connecting => "Connecting",
            ConnectionState::Offline => "Offline",
        }
    }
}
