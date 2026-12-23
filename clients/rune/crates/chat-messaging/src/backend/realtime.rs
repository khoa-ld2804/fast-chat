use super::*;

impl MessagingBackend {
    // ---------- Typing / presence ----------

    pub async fn send_typing(&self, room_id: &str, typing: bool) -> MsgResult<()> {
        self.rpc
            .realtime()
            .send_typing(proto::SendTypingRequest {
                room_id: room_id.to_owned(),
                typing,
            })
            .await
            .map_err(map_status)?;
        Ok(())
    }

    pub async fn get_presence(&self, room_id: &str) -> MsgResult<(Vec<String>, i64)> {
        let resp = self
            .rpc
            .realtime()
            .get_presence(proto::GetPresenceRequest {
                room_id: room_id.to_owned(),
            })
            .await
            .map_err(map_status)?
            .into_inner();
        Ok((resp.user_ids, resp.updated_at_ms))
    }
}
