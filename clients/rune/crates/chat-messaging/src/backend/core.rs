use super::*;

impl MessagingBackend {
    pub fn new(rpc: ChatRpc, config: AppConfig) -> Self {
        Self { rpc, config }
    }

    pub fn rpc(&self) -> &ChatRpc {
        &self.rpc
    }

    pub fn config(&self) -> &AppConfig {
        &self.config
    }
}
