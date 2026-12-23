use std::collections::VecDeque;
use std::net::SocketAddr;
use std::sync::{Arc, Mutex};

use chat_core::proto::{
    self, ListMyTasksRequest, ListMyTasksResponse, ListProjectMembersRequest,
    ListProjectMembersResponse, ListProjectsRequest, ListProjectsResponse, ListTasksRequest,
    ListTasksResponse, Project, ProjectMember, ProjectView, RemoveProjectMemberRequest,
    RemoveProjectMemberResponse, SetProjectMemberRequest, Task,
    project_service_server::{ProjectService, ProjectServiceServer},
};
use chat_core::{AppConfig, ChatRpc};
use chat_projects::api::ProjectApi;
use tokio::task::JoinHandle;
use tonic::transport::server::TcpIncoming;
use tonic::{Request, Response, Status};

#[derive(Default)]
pub(super) struct MockShared {
    pub(super) project_pages: Mutex<VecDeque<ListProjectsResponse>>,
    pub(super) task_pages: Mutex<VecDeque<ListTasksResponse>>,
    pub(super) my_task_pages: Mutex<VecDeque<ListMyTasksResponse>>,
    pub(super) project_requests: Mutex<Vec<ListProjectsRequest>>,
    pub(super) task_requests: Mutex<Vec<ListTasksRequest>>,
    pub(super) my_task_requests: Mutex<Vec<ListMyTasksRequest>>,
    pub(super) member_requests: Mutex<Vec<ListProjectMembersRequest>>,
    pub(super) set_member_requests: Mutex<Vec<SetProjectMemberRequest>>,
    pub(super) remove_member_requests: Mutex<Vec<RemoveProjectMemberRequest>>,
    pub(super) project_view: Mutex<Option<ProjectView>>,
    pub(super) members: Mutex<Vec<ProjectMember>>,
    pub(super) members_status: Mutex<Option<Status>>,
    pub(super) remove_status: Mutex<Option<Status>>,
    pub(super) set_status: Mutex<Option<Status>>,
}

#[derive(Clone)]
struct MockProjectService {
    shared: Arc<MockShared>,
}

impl MockShared {
    pub(super) fn push_projects(&self, pages: impl IntoIterator<Item = ListProjectsResponse>) {
        self.project_pages.lock().unwrap().extend(pages);
    }

    pub(super) fn push_tasks(&self, pages: impl IntoIterator<Item = ListTasksResponse>) {
        self.task_pages.lock().unwrap().extend(pages);
    }

    pub(super) fn push_my_tasks(&self, pages: impl IntoIterator<Item = ListMyTasksResponse>) {
        self.my_task_pages.lock().unwrap().extend(pages);
    }
}

#[tonic::async_trait]
impl ProjectService for MockProjectService {
    async fn list_projects(
        &self,
        request: Request<ListProjectsRequest>,
    ) -> Result<Response<ListProjectsResponse>, Status> {
        let req = request.into_inner();
        self.shared.project_requests.lock().unwrap().push(req);
        let page = self
            .shared
            .project_pages
            .lock()
            .unwrap()
            .pop_front()
            .unwrap_or_default();
        Ok(Response::new(page))
    }

    async fn list_tasks(
        &self,
        request: Request<ListTasksRequest>,
    ) -> Result<Response<ListTasksResponse>, Status> {
        let req = request.into_inner();
        self.shared.task_requests.lock().unwrap().push(req);
        let page = self
            .shared
            .task_pages
            .lock()
            .unwrap()
            .pop_front()
            .unwrap_or_default();
        Ok(Response::new(page))
    }

    async fn list_my_tasks(
        &self,
        request: Request<ListMyTasksRequest>,
    ) -> Result<Response<ListMyTasksResponse>, Status> {
        let req = request.into_inner();
        self.shared.my_task_requests.lock().unwrap().push(req);
        let page = self
            .shared
            .my_task_pages
            .lock()
            .unwrap()
            .pop_front()
            .unwrap_or_default();
        Ok(Response::new(page))
    }

    async fn get_project(
        &self,
        request: Request<proto::GetProjectRequest>,
    ) -> Result<Response<ProjectView>, Status> {
        let req = request.into_inner();
        let mut view = self
            .shared
            .project_view
            .lock()
            .unwrap()
            .clone()
            .unwrap_or_default();
        if view.project.is_none() {
            view.project = Some(Project {
                id: req.project_id,
                ..Default::default()
            });
        }
        Ok(Response::new(view))
    }

    async fn list_project_members(
        &self,
        request: Request<ListProjectMembersRequest>,
    ) -> Result<Response<ListProjectMembersResponse>, Status> {
        let req = request.into_inner();
        self.shared.member_requests.lock().unwrap().push(req);
        if let Some(status) = self.shared.members_status.lock().unwrap().clone() {
            return Err(status);
        }
        Ok(Response::new(ListProjectMembersResponse {
            members: self.shared.members.lock().unwrap().clone(),
        }))
    }

    async fn set_project_member(
        &self,
        request: Request<SetProjectMemberRequest>,
    ) -> Result<Response<ProjectMember>, Status> {
        let req = request.into_inner();
        self.shared
            .set_member_requests
            .lock()
            .unwrap()
            .push(req.clone());
        if let Some(status) = self.shared.set_status.lock().unwrap().clone() {
            return Err(status);
        }
        Ok(Response::new(ProjectMember {
            project_id: req.project_id,
            user_id: req.user_id,
            role: req.role,
            ..Default::default()
        }))
    }

    async fn remove_project_member(
        &self,
        request: Request<RemoveProjectMemberRequest>,
    ) -> Result<Response<RemoveProjectMemberResponse>, Status> {
        let req = request.into_inner();
        self.shared.remove_member_requests.lock().unwrap().push(req);
        if let Some(status) = self.shared.remove_status.lock().unwrap().clone() {
            return Err(status);
        }
        Ok(Response::new(RemoveProjectMemberResponse {}))
    }
}

pub(super) async fn start_mock(shared: Arc<MockShared>) -> (ProjectApi, JoinHandle<()>) {
    let incoming = TcpIncoming::bind("127.0.0.1:0".parse::<SocketAddr>().unwrap())
        .expect("bind mock tonic listener");
    let addr = incoming.local_addr().expect("mock local addr");
    let service = MockProjectService { shared };
    let handle = tokio::spawn(async move {
        let _ = tonic::transport::Server::builder()
            .add_service(ProjectServiceServer::new(service))
            .serve_with_incoming(incoming)
            .await;
    });
    let config = AppConfig {
        core_url: format!("http://{addr}"),
        ..Default::default()
    };
    let rpc = ChatRpc::connect_lazy(&config).expect("connect lazy to mock");
    (ProjectApi::new(rpc), handle)
}

pub(super) fn project(id: &str) -> Project {
    Project {
        id: id.to_owned(),
        ..Default::default()
    }
}

pub(super) fn task(id: &str) -> Task {
    Task {
        id: id.to_owned(),
        project_id: "p1".into(),
        ..Default::default()
    }
}

pub(super) fn member(user_id: &str, role: proto::ProjectMemberRole) -> ProjectMember {
    ProjectMember {
        project_id: "p1".into(),
        user_id: user_id.into(),
        role: role as i32,
        ..Default::default()
    }
}
