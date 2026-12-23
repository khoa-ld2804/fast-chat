//! Real gRPC DocumentService + document-room RPC helpers.
//!
//! Proto only exposes `DocumentService.GetDocument/UpdateDocument`; document
//! rooms are created/listed through `RoomService.CreateRoom/ListRooms`
//! (`kind == ROOM_KIND_DOCUMENT`). No rename/move/delete-room, sharing,
//! version-history or attachment RPCs exist in the current contract.

use std::collections::BTreeSet;

use chat_core::{ChatRpc, CoreError};
use chat_proto::v1 as proto;

use crate::documents::types::*;
use crate::error::{DomainError, DomainResult};
use crate::validation::{code_point_len, has_invalid_control, validate_client_request_id};

fn rpc_error(status: tonic::Status) -> DomainError {
    let error = CoreError::from_status(status);
    DomainError::from_core(&error)
}

fn check_room_id(room_id: &str) -> DomainResult<()> {
    if room_id.trim().is_empty() {
        Err(DomainError::invalid("room_id_required").with_field("room_id"))
    } else {
        Ok(())
    }
}

pub fn build_get_document_request(room_id: &str) -> DomainResult<proto::GetDocumentRequest> {
    check_room_id(room_id)?;
    Ok(proto::GetDocumentRequest {
        room_id: room_id.to_owned(),
    })
}

pub fn build_update_document_request(
    room_id: &str,
    base_revision: i64,
    title: &str,
    body_markdown: &str,
) -> DomainResult<proto::UpdateDocumentRequest> {
    validate_document_update(room_id, base_revision, title, body_markdown)?;
    Ok(proto::UpdateDocumentRequest {
        room_id: room_id.to_owned(),
        base_revision,
        title: title.to_owned(),
        body_markdown: body_markdown.to_owned(),
    })
}

/// Validation for `RoomService.CreateRoom` targeting `ROOM_KIND_DOCUMENT`.
pub fn build_create_document_room_request(
    name: &str,
    topic: &str,
    member_ids: &[String],
    client_request_id: &str,
    workspace_id: &str,
) -> DomainResult<proto::CreateRoomRequest> {
    if code_point_len(name.trim()) > 64 || has_invalid_control(name, false) {
        return Err(DomainError::invalid("invalid_room_name").with_field("name"));
    }
    if code_point_len(topic) > 256 || has_invalid_control(topic, true) {
        return Err(DomainError::invalid("invalid_topic").with_field("topic"));
    }
    if member_ids.is_empty() || member_ids.len() > 100 {
        return Err(DomainError::invalid("invalid_members").with_field("member_ids"));
    }
    let mut seen = BTreeSet::new();
    for member in member_ids {
        if member.trim().is_empty() || !seen.insert(member.as_str()) {
            return Err(DomainError::invalid("invalid_members").with_field("member_ids"));
        }
    }
    validate_client_request_id(client_request_id, "client_request_id")?;
    Ok(proto::CreateRoomRequest {
        kind: proto::RoomKind::Document as i32,
        name: name.trim().to_owned(),
        topic: topic.to_owned(),
        member_ids: member_ids.to_vec(),
        client_request_id: client_request_id.to_owned(),
        workspace_id: workspace_id.to_owned(),
    })
}

pub fn build_list_rooms_request(
    page_size: u32,
    cursor: &str,
    workspace_id: &str,
) -> DomainResult<proto::ListRoomsRequest> {
    if page_size > ROOM_LIST_MAX_PAGE_SIZE {
        return Err(DomainError::invalid("invalid_limit")
            .with_field("page_size")
            .with_limit(ROOM_LIST_MAX_PAGE_SIZE as u64));
    }
    if cursor.len() > 512 {
        return Err(DomainError::invalid("invalid_cursor").with_field("cursor"));
    }
    Ok(proto::ListRoomsRequest {
        page_size,
        cursor: cursor.to_owned(),
        workspace_id: workspace_id.to_owned(),
    })
}

/// DocumentService RPC wrapper.
#[derive(Clone)]
pub struct DocumentRpc {
    rpc: ChatRpc,
}

impl DocumentRpc {
    pub fn new(rpc: ChatRpc) -> Self {
        Self { rpc }
    }

    pub fn chat_rpc(&self) -> &ChatRpc {
        &self.rpc
    }

    pub async fn get_document(&self, room_id: &str) -> DomainResult<DocumentRecord> {
        let request = build_get_document_request(room_id)?;
        let mut client = self.rpc.document();
        let response = client
            .get_document(request)
            .await
            .map(tonic::Response::into_inner)
            .map_err(rpc_error)?;
        response
            .document
            .map(DocumentRecord::from)
            .ok_or_else(|| DomainError::not_found("document_not_found").with_field("room_id"))
    }

    pub async fn update_document(
        &self,
        room_id: &str,
        base_revision: i64,
        title: &str,
        body_markdown: &str,
    ) -> DomainResult<DocumentRecord> {
        let request = build_update_document_request(room_id, base_revision, title, body_markdown)?;
        let mut client = self.rpc.document();
        let response = client
            .update_document(request)
            .await
            .map(tonic::Response::into_inner)
            .map_err(rpc_error)?;
        let document = response
            .document
            .ok_or_else(|| DomainError::not_found("document_not_found").with_field("room_id"))?;
        let mut record = DocumentRecord::from(document);
        // Defensive: the server must advance the revision on success.
        if record.revision < base_revision {
            return Err(DomainError::new(
                crate::error::ErrorCode::Internal,
                "invalid_revision_from_server",
            ));
        }
        if record.room_id.is_empty() {
            record.room_id = room_id.to_owned();
        }
        Ok(record)
    }
}

/// RoomService helpers for document rooms (DOCUMENT kind).
#[derive(Clone)]
pub struct DocumentRoomRpc {
    rpc: ChatRpc,
}

impl DocumentRoomRpc {
    pub fn new(rpc: ChatRpc) -> Self {
        Self { rpc }
    }

    pub async fn create_document_room(
        &self,
        name: &str,
        topic: &str,
        member_ids: &[String],
        client_request_id: &str,
        workspace_id: &str,
    ) -> DomainResult<proto::Room> {
        let request = build_create_document_room_request(
            name,
            topic,
            member_ids,
            client_request_id,
            workspace_id,
        )?;
        let mut client = self.rpc.room();
        client
            .create_room(request)
            .await
            .map(tonic::Response::into_inner)
            .map_err(rpc_error)
    }

    /// Lists rooms and filters to DOCUMENT rooms; returns `(document_rooms,
    /// next_cursor)`. Pages with no document rooms are skipped automatically
    /// (guarded against repeated cursors).
    pub async fn list_document_rooms(
        &self,
        page_size: u32,
        cursor: &str,
        workspace_id: &str,
    ) -> DomainResult<(Vec<proto::Room>, Option<String>)> {
        let mut next_cursor = cursor.to_owned();
        let mut seen = std::collections::BTreeSet::new();
        let mut client = self.rpc.room();
        loop {
            if !next_cursor.is_empty() && !seen.insert(next_cursor.clone()) {
                return Err(DomainError::failed_precondition("invalid_cursor").with_field("cursor"));
            }
            let request = build_list_rooms_request(page_size, &next_cursor, workspace_id)?;
            let response = client
                .list_rooms(request)
                .await
                .map(tonic::Response::into_inner)
                .map_err(rpc_error)?;
            let rooms: Vec<proto::Room> = response
                .rooms
                .into_iter()
                .filter(|room| room.kind == proto::RoomKind::Document as i32)
                .collect();
            let next = if response.next_cursor.is_empty() {
                None
            } else {
                Some(response.next_cursor)
            };
            if !rooms.is_empty() || next.is_none() {
                return Ok((rooms, next));
            }
            next_cursor = next.unwrap_or_default();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::ErrorCode;

    #[test]
    fn update_request_validation_mirrors_limits() {
        let req = build_update_document_request("room-doc", 2, "Plan", "# Hello").unwrap();
        assert_eq!(req.base_revision, 2);
        assert_eq!(req.title, "Plan");
        assert_eq!(req.body_markdown, "# Hello");
        assert_eq!(
            build_update_document_request("room-doc", 0, "Plan", "")
                .unwrap_err()
                .reason,
            "invalid_revision"
        );
        let err = build_update_document_request("room-doc", 2, &"a".repeat(161), "").unwrap_err();
        assert_eq!(err.code, ErrorCode::InvalidArgument);
        assert_eq!(err.reason, "document_title_too_long");
        assert_eq!(err.limit, Some(160));
        assert_eq!(
            build_get_document_request("  ").unwrap_err().reason,
            "room_id_required"
        );
    }

    #[test]
    fn document_room_create_and_list_validation() {
        let req = build_create_document_room_request(
            " Spec ",
            "",
            &["user-2".to_owned()],
            "req-1",
            "ws-1",
        )
        .unwrap();
        assert_eq!(req.kind, proto::RoomKind::Document as i32);
        assert_eq!(req.name, "Spec");
        assert_eq!(req.member_ids, vec!["user-2"]);
        assert!(build_create_document_room_request("", "", &[], "", "").is_err());
        assert_eq!(
            build_create_document_room_request("", "", &["u".into()], "bad id", "")
                .unwrap_err()
                .reason,
            "invalid_idempotency_key"
        );
        assert_eq!(
            build_list_rooms_request(201, "", "").unwrap_err().reason,
            "invalid_limit"
        );
        assert!(build_list_rooms_request(200, "", "").is_ok());
    }
}
