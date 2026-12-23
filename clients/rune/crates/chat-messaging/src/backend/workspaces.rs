use super::*;

impl MessagingBackend {
    // ---------- Workspaces ----------

    pub async fn list_workspaces(&self) -> MsgResult<(Vec<proto::Workspace>, Option<String>)> {
        let resp = self
            .rpc
            .workspace()
            .list_workspaces(proto::ListWorkspacesRequest {})
            .await
            .map_err(map_status)?
            .into_inner();
        Ok((
            resp.workspaces,
            Some(resp.active_workspace_id).filter(|s| !s.is_empty()),
        ))
    }

    pub async fn select_workspace(
        &self,
        workspace_id: &str,
    ) -> MsgResult<Option<proto::Workspace>> {
        if workspace_id.trim().is_empty() {
            return Err(MessagingError::new(
                "invalid_id",
                "workspace_id is required",
                false,
            ));
        }
        let resp = self
            .rpc
            .workspace()
            .select_workspace(proto::SelectWorkspaceRequest {
                workspace_id: workspace_id.to_owned(),
            })
            .await
            .map_err(map_status)?
            .into_inner();
        Ok(resp.workspace)
    }
}
