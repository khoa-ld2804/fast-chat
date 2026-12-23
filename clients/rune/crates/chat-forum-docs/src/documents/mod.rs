//! Documents domain: types, validation, save/conflict state machine, RPC,
//! room tree/sidebar, controller and Rune editor/preview view.

pub mod controller;
pub mod rpc;
pub mod selectors;
pub mod state;
pub mod tree;
pub mod types;
pub mod view;

pub use controller::DocumentController;
pub use rpc::{
    DocumentRoomRpc, DocumentRpc, build_create_document_room_request, build_get_document_request,
    build_list_rooms_request, build_update_document_request,
};
pub use selectors::{
    DocumentView, document_error_text, document_status_message, select_document_view,
};
pub use state::{
    AutosavePolicy, DocumentAction, DocumentEffect, DocumentInitOptions, DocumentMode,
    DocumentPendingSave, DocumentSaveStatus, DocumentState,
};
pub use tree::{DocumentNodeKind, DocumentTree, DocumentTreeNode, SidebarRow};
pub use types::*;
pub use view::{DocumentHost, DocumentWorkspace, view};
