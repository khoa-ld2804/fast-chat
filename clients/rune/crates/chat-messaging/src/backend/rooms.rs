use super::*;

impl MessagingBackend {
    // ---------- Rooms / membership ----------

    /// List all rooms (paginated, page size 200) plus read states.
    pub async fn list_all_rooms(&self, workspace_id: Option<&str>) -> MsgResult<RoomDiscovery> {
        let mut out = RoomDiscovery::default();
        let mut cursor = String::new();
        let workspace = workspace_id.unwrap_or("");
        for _page in 0..20 {
            let (page_size, cursor_ref) = normalize_rooms_page(MAX_ROOMS_PAGE_SIZE, &cursor)
                .map_err(MessagingError::from_code)?;
            let resp = self
                .rpc
                .room()
                .list_rooms(proto::ListRoomsRequest {
                    page_size,
                    cursor: cursor_ref.to_owned(),
                    workspace_id: workspace.to_owned(),
                })
                .await
                .map_err(map_status)?
                .into_inner();
            out.rooms.extend(resp.rooms);
            for rs in resp.read_states {
                match out
                    .read_states
                    .iter_mut()
                    .find(|existing| existing.room_id == rs.room_id)
                {
                    Some(existing) => {
                        existing.last_read_seq = existing.last_read_seq.max(rs.last_read_seq);
                    }
                    None => out.read_states.push(rs),
                }
            }
            if resp.next_cursor.is_empty() || resp.next_cursor == cursor {
                return Ok(out);
            }
            if resp.next_cursor.len() > crate::limits::MAX_CURSOR_BYTES {
                return Err(MessagingError::from_code("invalid_cursor"));
            }
            cursor = resp.next_cursor;
        }
        Ok(out)
    }

    pub async fn get_room(&self, room_id: &str) -> MsgResult<proto::Room> {
        if room_id.is_empty() {
            return Err(MessagingError::new(
                "invalid_id",
                "room_id is required",
                false,
            ));
        }
        self.rpc
            .room()
            .get_room(proto::GetRoomRequest {
                room_id: room_id.to_owned(),
            })
            .await
            .map_err(map_status)
            .map(|r| r.into_inner())
    }

    pub async fn create_room(
        &self,
        kind: proto::RoomKind,
        name: &str,
        topic: &str,
        member_ids: &[String],
        workspace_id: Option<&str>,
        me_id: &str,
    ) -> MsgResult<proto::Room> {
        let (name, topic, others) = validate_create_room(kind, name, topic, member_ids, me_id)
            .map_err(MessagingError::from_code)?;
        let request_id = uuid::Uuid::new_v4().to_string();
        let resp = self
            .rpc
            .room()
            .create_room(proto::CreateRoomRequest {
                kind: kind as i32,
                name,
                topic,
                member_ids: others,
                client_request_id: request_id,
                workspace_id: workspace_id.unwrap_or("").to_owned(),
            })
            .await
            .map_err(map_status)?
            .into_inner();
        Ok(resp)
    }

    pub async fn join_room(&self, room_id: &str) -> MsgResult<proto::RoomMember> {
        let request_id = uuid::Uuid::new_v4().to_string();
        self.rpc
            .room()
            .join_room(proto::JoinRoomRequest {
                room_id: room_id.to_owned(),
                client_request_id: request_id,
            })
            .await
            .map_err(map_status)
            .map(|r| r.into_inner())
    }

    pub async fn leave_room(&self, room_id: &str) -> MsgResult<()> {
        let request_id = uuid::Uuid::new_v4().to_string();
        self.rpc
            .room()
            .leave_room(proto::LeaveRoomRequest {
                room_id: room_id.to_owned(),
                client_request_id: request_id,
            })
            .await
            .map_err(map_status)?;
        Ok(())
    }
}
