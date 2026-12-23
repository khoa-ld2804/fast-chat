//! Integrated Fast Chat native application state and view.
//!
//! Composes the feature-domain controllers (auth, messaging, search,
//! forum/docs, projects, settings) over the shared `chat-core` RPC/realtime
//! transport and `chat-ui` design system. `Demo` mode seeds deterministic
//! scenes for headless snapshots; `Live` mode talks to the Go core using
//! `AppConfig::from_env()`.

use std::collections::VecDeque;
use std::rc::Rc;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{Duration, Instant};

use tokio::sync::mpsc as tokio_mpsc;

use chat_auth::{AuthAction, AuthController, AuthHost, RpcAuthBackend};
use chat_core::realtime::{RealtimeHandle, RealtimeStatus, RealtimeUpdate, RealtimeUpdateReceiver};
use chat_core::{AppConfig, ChatRpc, SessionManager, proto};
use chat_forum_docs::documents::controller::DocumentRemoteOutcome;
use chat_forum_docs::documents::{DocumentController, DocumentEffect, DocumentHost};
use chat_forum_docs::forum::controller::ForumRemoteOutcome;
use chat_forum_docs::forum::{ForumController, ForumEffect, ForumHost};
use chat_forum_docs::{
    DocumentState, DocumentWorkspace, ForumDocsState, ForumDocsTab, ForumDocsTabHost, ForumState,
};
use chat_messaging::{Action as MsgAction, MessagingHost, MessagingService, MessagingState};
use chat_platform::Platform;
use chat_projects::view::ProjectsHost;
use chat_projects::{
    ProjectApi, ProjectError, ProjectsAction, ProjectsCommand, ProjectsRoute, ProjectsState,
    WorkspaceRole,
};
use chat_search::{SearchAction, SearchHost, SearchState, SearchWorker, documents_from_store};
use chat_settings::{Action as SettingsAction, SettingsController, SettingsHost};
use chat_ui::icons;
use chat_ui::kit;
use chat_ui::primitives::{ButtonKind, button, icon_button, workspace_tile};
use chat_ui::shell::{ConnectionState, Screen};
use chat_ui::theme::{ChatTokens, Palette, ThemeMode, scale};
use rune::{Cx, El, GrowthSpec, Key, KeyEvent, ScrollSpec, Tx, col, el, row, text};

/// Hard upper bounds so a hung domain never leaves the UI loading forever.
const BOOT_DOMAIN_TIMEOUT: Duration = Duration::from_secs(6);
const REALTIME_BOOT_TIMEOUT: Duration = Duration::from_secs(8);

/// Runtime source for the app state.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RuntimeMode {
    /// Deterministic seed data for headless snapshots / offline preview.
    Demo,
    /// Live Go core over gRPC + Centrifugo.
    Live,
}

/// Overlay surfaces shown above the workspace shell.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum OverlayMode {
    #[default]
    None,
    /// Auth/security screen (signed-out live mode or explicit request).
    Auth,
}

/// Actionable, typed failure surfaced per boot domain. `code` keeps the
/// domain reason/code so UI/logs can distinguish failures instead of erasing
/// them into one opaque string.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BootFailure {
    pub code: String,
    pub message: String,
    pub retryable: bool,
}

impl BootFailure {
    pub fn new(code: impl Into<String>, message: impl Into<String>, retryable: bool) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
            retryable,
        }
    }

    pub fn from_domain(err: &chat_forum_docs::DomainError) -> Self {
        Self {
            code: format!("{}:{}", err.code.as_str(), err.reason),
            message: err.to_string(),
            retryable: err.retryable,
        }
    }

    pub fn from_messaging(err: &chat_messaging::MessagingError) -> Self {
        Self {
            code: err.code.clone(),
            message: format!("{}: {}", err.code, err.message),
            retryable: err.retryable,
        }
    }

    pub fn from_project(err: &ProjectError) -> Self {
        let mut message = format!("{}:{} — {}", err.code, err.reason, err.message);
        if let Some(field) = &err.field {
            message.push_str(&format!(" (field={field})"));
        }
        if let Some(action) = &err.action {
            message.push_str(&format!(" (action={action})"));
        }
        if let Some(after) = err.retry_after_ms {
            message.push_str(&format!(" (retry_after_ms={after})"));
        }
        Self {
            code: format!("{}:{}", err.code, err.reason),
            message,
            retryable: err.retryable,
        }
    }

    pub fn from_settings(stage: &str, err: &chat_settings::SettingsError) -> Self {
        Self {
            code: format!("{}:{}", stage, err.reason()),
            message: format!("{stage}: {err}"),
            retryable: err.retryable(),
        }
    }

    pub fn from_string(code: impl Into<String>, err: impl Into<String>, retryable: bool) -> Self {
        Self::new(code, err, retryable)
    }

    /// Human/UI/log representation with recovery hint when applicable.
    pub fn actionable(&self) -> String {
        if self.retryable {
            format!("{} [{}] (retryable)", self.message, self.code)
        } else {
            format!("{} [{}]", self.message, self.code)
        }
    }
}

impl std::fmt::Display for BootFailure {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.actionable())
    }
}

/// Explicit first-load state per domain. `boot_ready` only becomes true when
/// every required domain is `Ready`; failures never masquerade as ready.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub enum BootStatus {
    #[default]
    Pending,
    Ready,
    Failed(BootFailure),
}

impl BootStatus {
    pub fn is_ready(&self) -> bool {
        matches!(self, BootStatus::Ready)
    }

    pub fn is_settled(&self) -> bool {
        !matches!(self, BootStatus::Pending)
    }

    pub fn failure(&self) -> Option<&BootFailure> {
        match self {
            BootStatus::Failed(err) => Some(err),
            _ => None,
        }
    }
}

/// Domains tracked by the live boot gate and error surface.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum BootDomain {
    Auth,
    Messaging,
    ActiveRoom,
    Search,
    Forum,
    Documents,
    Projects,
    Settings,
    Notifications,
    Realtime,
}

impl BootDomain {
    pub const ALL: [BootDomain; 10] = [
        BootDomain::Auth,
        BootDomain::Messaging,
        BootDomain::ActiveRoom,
        BootDomain::Search,
        BootDomain::Forum,
        BootDomain::Documents,
        BootDomain::Projects,
        BootDomain::Settings,
        BootDomain::Notifications,
        BootDomain::Realtime,
    ];

    pub const fn label(self) -> &'static str {
        match self {
            BootDomain::Auth => "auth",
            BootDomain::Messaging => "messaging",
            BootDomain::ActiveRoom => "room",
            BootDomain::Search => "search",
            BootDomain::Forum => "forum",
            BootDomain::Documents => "documents",
            BootDomain::Projects => "projects",
            BootDomain::Settings => "settings",
            BootDomain::Notifications => "notifications",
            BootDomain::Realtime => "realtime",
        }
    }
}

/// Background result of the first live-messaging bootstrap.
struct MessagingBoot {
    messaging: MessagingState,
    service: MessagingService,
    realtime_rx: RealtimeUpdateReceiver,
    realtime_handle: Option<RealtimeHandle>,
    channels: String,
    failure: Option<BootFailure>,
}

/// Result payload of background settings bootstrap (no controller moved out).
struct SettingsBoot {
    state: chat_settings::SettingsState,
    failure: Option<BootFailure>,
}

/// Background work for a single project command, correlated with the
/// workspace/selection epoch that queued it.
#[derive(Clone)]
struct ProjectCommandContext {
    command: ProjectsCommand,
    workspace_id: String,
    selection_epoch: u64,
    project_id: Option<String>,
    task_id: Option<String>,
}

struct ProjectCommandTask {
    context: ProjectCommandContext,
    result: Result<chat_projects::api::CommandOutcome, ProjectError>,
}

/// Data fetched by the projects bootstrap task; application to
/// `ProjectsState` happens on the UI thread so concurrent selections survive.
struct ProjectsBootData {
    workspace_id: String,
    list: Result<Vec<proto::Project>, ProjectError>,
    my_tasks: Result<Vec<proto::Task>, ProjectError>,
    notifications: Result<(Vec<proto::Notification>, u32), ProjectError>,
    active: Option<(
        proto::ProjectView,
        Vec<proto::ProjectMember>,
        Vec<proto::Task>,
    )>,
    active_error: Option<ProjectError>,
}

/// Initial forum page fetched off-thread; applied to the live UI state.
struct ForumBoot {
    response: proto::ListForumPostsResponse,
    rpc: chat_forum_docs::forum::ForumRpc,
}

/// Initial document fetched off-thread; never replaces dirty local drafts.
struct DocumentBoot {
    record: chat_forum_docs::documents::DocumentRecord,
    rpc: chat_forum_docs::DocumentRpc,
}

/// Messages from background live-boot work back to the UI thread.
enum BootEvent {
    Messaging(Result<Box<MessagingBoot>, BootFailure>),
    Settings(Result<Box<SettingsBoot>, BootFailure>),
    RoomHistory {
        room_id: String,
        result: Result<(Vec<proto::Message>, bool), BootFailure>,
    },
    Forum(Result<Box<ForumBoot>, BootFailure>),
    Documents(Result<Box<DocumentBoot>, BootFailure>),
    Projects(Result<Box<ProjectsBootData>, BootFailure>),
    MessagingEffect {
        outcome: chat_messaging::RemoteEffectOutcome,
        service: Box<MessagingService>,
    },
    ForumPump {
        effect: Option<ForumEffect>,
        result: Option<Result<ForumRemoteOutcome, chat_forum_docs::DomainError>>,
    },
    DocumentPump {
        effect: Option<DocumentEffect>,
        generation: u64,
        result: Option<Result<DocumentRemoteOutcome, chat_forum_docs::DomainError>>,
    },
    ProjectCommand(ProjectCommandTask),
}

/// Per-domain readiness for the live first-load budget (<1s local).
#[derive(Default)]
struct BootFlags {
    auth: BootStatus,
    messaging: BootStatus,
    active_room: BootStatus,
    search: BootStatus,
    forum: BootStatus,
    documents: BootStatus,
    projects: BootStatus,
    settings: BootStatus,
    notifications: BootStatus,
    realtime: BootStatus,
}

impl BootFlags {
    fn get(&self, domain: BootDomain) -> BootStatus {
        match domain {
            BootDomain::Auth => self.auth.clone(),
            BootDomain::Messaging => self.messaging.clone(),
            BootDomain::ActiveRoom => self.active_room.clone(),
            BootDomain::Search => self.search.clone(),
            BootDomain::Forum => self.forum.clone(),
            BootDomain::Documents => self.documents.clone(),
            BootDomain::Projects => self.projects.clone(),
            BootDomain::Settings => self.settings.clone(),
            BootDomain::Notifications => self.notifications.clone(),
            BootDomain::Realtime => self.realtime.clone(),
        }
    }

    fn set(&mut self, domain: BootDomain, status: BootStatus) {
        match domain {
            BootDomain::Auth => self.auth = status,
            BootDomain::Messaging => self.messaging = status,
            BootDomain::ActiveRoom => self.active_room = status,
            BootDomain::Search => self.search = status,
            BootDomain::Forum => self.forum = status,
            BootDomain::Documents => self.documents = status,
            BootDomain::Projects => self.projects = status,
            BootDomain::Settings => self.settings = status,
            BootDomain::Notifications => self.notifications = status,
            BootDomain::Realtime => self.realtime = status,
        }
    }
}

struct BootState {
    tx: tokio_mpsc::UnboundedSender<BootEvent>,
    rx: tokio_mpsc::UnboundedReceiver<BootEvent>,
    flags: BootFlags,
    ready_reported: bool,
    started: Instant,
    realtime_connected: bool,
    realtime_subscribed: Vec<String>,
    settings_started: bool,
    forum_started: bool,
    docs_started: bool,
    projects_started: bool,
    required_room_channel: Option<String>,
    active_room_id: Option<String>,
    search_docs: usize,
}

/// Integrated application state.
pub struct AppState {
    app_started: Instant,
    first_view_logged: AtomicBool,
    first_view_ms: AtomicU64,
    max_poll_us: AtomicU64,
    pub mode: RuntimeMode,
    pub screen: Screen,
    pub overlay: OverlayMode,
    pub selected_room_id: Option<String>,
    pub mobile_chat_open: bool,
    pub connection: ConnectionState,

    pub config: AppConfig,
    pub rpc: Option<ChatRpc>,
    pub sessions: Arc<SessionManager>,

    pub auth: AuthController,
    pub messaging: MessagingState,
    pub search: SearchState,
    pub forum_docs: ForumDocsState,
    pub projects: ProjectsState,
    pub settings: SettingsController,
    /// Live-mode cold disk cache (bounded local snapshot of inactive rooms).
    cache: Option<Arc<chat_cache::DiskCache>>,

    // Live async plumbing.
    live_runtime: Option<tokio::runtime::Runtime>,
    messaging_service: Option<MessagingService>,
    realtime_handle: Option<RealtimeHandle>,
    realtime_rx: Option<RealtimeUpdateReceiver>,
    forum_controller: Option<ForumController>,
    document_controller: Option<DocumentController>,
    project_api: Option<ProjectApi>,
    search_worker: Option<SearchWorker>,
    search_rpc: Option<chat_search::SearchRpc>,
    waker: Option<rune::Waker>,
    boot: Option<BootState>,
    in_flight_project_commands: usize,
    in_flight_project_command: Option<ProjectCommandContext>,
    boot_retry: u32,
    settings_boot_baseline: Option<chat_settings::SettingsState>,
    messaging_effect_in_flight: bool,
    pending_messaging_effects: VecDeque<chat_messaging::Effect>,
    forum_pump_in_flight: bool,
    doc_pump_in_flight: bool,
    realtime_status: Option<RealtimeStatus>,
    pub live_boot_started: bool,
    pub authenticated_bootstrapped: bool,
    pub last_error: Option<String>,
    pub last_live_event: Option<String>,
}

/* ------------------------------ modules -------------------------------- */

mod boot;
mod cache;
mod hosts;
mod offline;
mod pump;
mod scene;
mod state;
mod view;

pub use scene::*;
pub use view::*;
pub(crate) use hosts::*;
pub(crate) use offline::*;

#[cfg(test)]
mod tests {
    mod boot_correctness;
    mod cold_cache;
    mod shell_parity;
}

