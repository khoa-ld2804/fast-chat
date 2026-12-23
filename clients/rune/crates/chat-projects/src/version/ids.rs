pub const CLIENT_REQUEST_ID_MAX: usize = 64;
pub fn new_client_request_id() -> String {
    uuid::Uuid::new_v4().simple().to_string()
}

pub fn format_task_key(project_key: &str, task_number: i64) -> String {
    format!("{project_key}-{task_number}")
}

pub fn entity_key(kind: &str, id: &str) -> String {
    format!("{kind}:{id}")
}
