use std::future::Future;

use chat_core::proto::project_service_client::ProjectServiceClient;
use chat_core::{ChatRpc, CoreError};
use tonic::service::interceptor::InterceptedService;
use tonic::transport::Channel;
use tonic::{Response, Status};

use crate::version::ProjectError;

pub(super) type AuthedChannel = InterceptedService<Channel, chat_core::AuthInterceptor>;

#[derive(Clone)]
pub struct ProjectApi {
    pub(super) rpc: ChatRpc,
}

impl ProjectApi {
    pub fn new(rpc: ChatRpc) -> Self {
        Self { rpc }
    }

    pub fn rpc(&self) -> &ChatRpc {
        &self.rpc
    }

    pub fn client(&self) -> ProjectServiceClient<AuthedChannel> {
        self.rpc.project()
    }

    pub(super) async fn finish<T>(
        &self,
        fut: impl Future<Output = Result<Response<T>, Status>>,
    ) -> Result<T, ProjectError> {
        match tokio::time::timeout(self.rpc.rpc_timeout(), fut).await {
            Ok(Ok(resp)) => Ok(resp.into_inner()),
            Ok(Err(status)) => Err(ProjectError::from_core(&CoreError::from_status(status))),
            Err(_) => {
                let mut err = ProjectError::from_reason("unavailable", "request timed out");
                err.retryable = true;
                err.retry_after_ms = Some(1_000);
                Err(err)
            }
        }
    }

    /// Some servers expose Connect unary errors on non-gRPC paths; normalize
    /// tonic status codes into the PM error taxonomy consistently.
    pub fn normalize_status(status: Status) -> ProjectError {
        ProjectError::from_core(&CoreError::from_status(status))
    }
}
