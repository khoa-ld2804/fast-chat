use super::*;

impl MessagingBackend {
    // ---------- Read state ----------

    pub async fn mark_read(&self, room_id: &str, up_to_seq: i64) -> MsgResult<proto::ReadState> {
        if room_id.is_empty() {
            return Err(MessagingError::new(
                "invalid_id",
                "room_id is required",
                false,
            ));
        }
        if up_to_seq < 0 {
            return Err(MessagingError::new(
                "invalid_range",
                "invalid up_to_seq",
                false,
            ));
        }
        self.rpc
            .room()
            .mark_read(proto::MarkReadRequest {
                room_id: room_id.to_owned(),
                up_to_seq,
            })
            .await
            .map_err(map_status)
            .map(|r| r.into_inner())
    }

    pub async fn get_read_states(&self, room_ids: &[String]) -> MsgResult<Vec<proto::ReadState>> {
        let resp = self
            .rpc
            .room()
            .get_read_states(proto::GetReadStatesRequest {
                room_ids: room_ids.to_vec(),
            })
            .await
            .map_err(map_status)?
            .into_inner();
        Ok(resp.read_states)
    }
}
