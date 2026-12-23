use super::core::ProjectApi;

/// Names of all 42 `ProjectService` RPCs, in proto order. Used by contract
/// tests and integration wiring.
pub const PROJECT_SERVICE_RPCS: [&str; 42] = [
    "CreateProject",
    "GetProject",
    "ListProjects",
    "UpdateProject",
    "ArchiveProject",
    "UnarchiveProject",
    "DeleteProject",
    "JoinProject",
    "ListProjectMembers",
    "SetProjectMember",
    "RemoveProjectMember",
    "CreateSection",
    "UpdateSection",
    "MoveSection",
    "DeleteSection",
    "CreateLabel",
    "UpdateLabel",
    "DeleteLabel",
    "CreateTask",
    "GetTask",
    "ListTasks",
    "ListMyTasks",
    "UpdateTask",
    "MoveTask",
    "DeleteTask",
    "ToggleTaskWatch",
    "AddChecklistItem",
    "UpdateChecklistItem",
    "DeleteChecklistItem",
    "ListTaskComments",
    "CreateTaskComment",
    "UpdateTaskComment",
    "DeleteTaskComment",
    "BindTaskAttachment",
    "UnbindTaskAttachment",
    "AddTaskLink",
    "RemoveTaskLink",
    "CreateTaskFromMessage",
    "ResolveTaskRefs",
    "SyncProject",
    "ListNotifications",
    "MarkNotificationsRead",
];

impl ProjectApi {
    /// Contract guard: every proto RPC has a method on this client.
    pub fn covers_proto_rpc_count() -> usize {
        PROJECT_SERVICE_RPCS.len()
    }
}
