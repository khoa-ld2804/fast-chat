use chat_core::proto;
use chat_core::realtime::{RealtimeEvent, RealtimeStatus};
use chat_core::store::PendingSend;
use chat_platform::PickedFile;

use crate::upload::UploadError;

use super::types::{ConnectionPhase, MessagingError};

/// UI-only side effects produced by the reducer.
#[derive(Debug, Clone, PartialEq)]
pub enum Effect {
    LoadWorkspaces,
    SelectWorkspace {
        workspace_id: String,
    },
    LoadRooms {
        workspace_id: Option<String>,
    },
    LoadRoom {
        room_id: String,
    },
    LoadOlder {
        room_id: String,
        before_seq: i64,
    },
    CatchUp {
        room_id: String,
    },
    Send {
        pending: PendingSend,
        kind: proto::MessageKind,
    },
    Edit {
        message_id: String,
        text: String,
    },
    Delete {
        message_id: String,
    },
    ToggleReaction {
        message_id: String,
        emoji: String,
    },
    Pin {
        message_id: String,
        pinned: bool,
    },
    MarkRead {
        room_id: String,
        up_to_seq: i64,
    },
    SendTyping {
        room_id: String,
        typing: bool,
    },
    GetPresence {
        room_id: String,
    },
    StartUpload {
        local_id: String,
    },
    CancelUploadTransport {
        local_id: String,
    },
    RefreshAttachment {
        attachment_id: String,
    },
    CreateRoom {
        kind: proto::RoomKind,
        name: String,
        topic: String,
        member_ids: Vec<String>,
        workspace_id: Option<String>,
    },
    JoinRoom {
        room_id: String,
    },
    LeaveRoom {
        room_id: String,
    },
    UpdateRealtimeChannels {
        user_id: Option<String>,
        room_ids: Vec<String>,
    },
}

/// All user/system inputs the messaging reducer understands.
#[derive(Debug, Clone, PartialEq)]
pub enum Action {
    SetConnection(ConnectionPhase),
    RealtimeStatus(RealtimeStatus),
    RealtimeEvent(RealtimeEvent),
    RealtimeSubscribed {
        channel: String,
    },
    PresenceInvalidated {
        room_id: String,
    },
    Tick {
        now_ms: i64,
    },
    ClearError,

    // Discovery / rooms
    ReloadWorkspaces,
    WorkspacesLoaded {
        workspaces: Vec<proto::Workspace>,
        active_workspace_id: Option<String>,
    },
    WorkspacesFailed(MessagingError),
    SelectWorkspace {
        workspace_id: Option<String>,
    },
    RoomsLoaded {
        workspace_id: Option<String>,
        rooms: Vec<proto::Room>,
        read_states: Vec<proto::ReadState>,
    },
    RoomsFailed {
        workspace_id: Option<String>,
        error: MessagingError,
    },
    SelectRoom {
        room_id: Option<String>,
    },
    RoomUpserted(proto::Room),
    RoomRemoved {
        room_id: String,
    },
    ToggleCreateRoom,
    SetCreateKind(proto::RoomKind),
    CreateRoomFromPanel,
    CreateRoom {
        kind: proto::RoomKind,
        name: String,
        topic: String,
        member_ids: Vec<String>,
    },
    RoomCreated(proto::Room),
    RoomActionFailed(MessagingError),
    JoinRoom {
        room_id: String,
    },
    JoinedRoom {
        room: proto::Room,
        member: proto::RoomMember,
    },
    LeaveRoom {
        room_id: String,
    },
    RoomLeft {
        room_id: String,
    },

    // History
    LoadRoomRequested {
        room_id: String,
    },
    LoadOlderRequested {
        room_id: String,
    },
    HistoryLoaded {
        room_id: String,
        messages: Vec<proto::Message>,
        has_more: bool,
        initial: bool,
    },
    HistoryFailed {
        room_id: String,
        error: MessagingError,
        initial: bool,
    },
    CatchUpLoaded {
        room_id: String,
        messages: Vec<proto::Message>,
        has_more: bool,
    },
    CatchUpFailed {
        room_id: String,
        error: MessagingError,
    },
    CatchUpRequested {
        room_id: String,
    },

    // Messages
    SendMessage {
        text: String,
    },
    PendingAcked {
        client_message_id: String,
        message: proto::Message,
    },
    MessageFailed {
        client_message_id: String,
        error: MessagingError,
    },
    RetryPending {
        client_message_id: String,
    },
    DismissPending {
        client_message_id: String,
    },
    StartEdit {
        message_id: String,
    },
    SubmitEdit {
        text: String,
    },
    CancelEdit,
    DeleteMessage {
        message_id: String,
    },
    ToggleReaction {
        message_id: String,
        emoji: String,
    },
    TogglePin {
        message_id: String,
    },
    SetReply {
        message_id: Option<String>,
    },
    MessageUpserted(proto::Message),
    MessageDeleted {
        message_id: String,
    },
    MessageActionFailed(MessagingError),

    // Read / typing / presence
    ReadState(proto::ReadState),
    ReadStateFailed {
        room_id: String,
    },
    TypingActivity {
        room_id: Option<String>,
    },
    TypingStopped {
        room_id: Option<String>,
    },
    PresenceLoaded {
        room_id: String,
        user_ids: Vec<String>,
        updated_at_ms: i64,
    },

    // Attachments / uploads
    AttachmentsPicked {
        files: Vec<PickedFile>,
    },
    RetryUpload {
        local_id: String,
    },
    CancelUpload {
        local_id: String,
    },
    RemoveUpload {
        local_id: String,
    },
    UploadPresigned {
        local_id: String,
        attachment_id: String,
        upload_url: String,
        method: String,
        headers: std::collections::BTreeMap<String, String>,
        expires_at_ms: i64,
    },
    UploadProgress {
        local_id: String,
        sent: u64,
    },
    UploadPutDone {
        local_id: String,
    },
    UploadCompleted {
        local_id: String,
        attachment: proto::Attachment,
    },
    UploadFailed {
        local_id: String,
        error: UploadError,
    },
    RefreshAttachment {
        attachment_id: String,
    },
    AttachmentRefreshed {
        attachment_id: String,
        attachment: proto::Attachment,
    },
    AttachmentActionFailed(MessagingError),
}
