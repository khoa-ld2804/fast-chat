use super::*;

#[test]
fn all_42_project_rpcs_are_named() {
    assert_eq!(PROJECT_SERVICE_RPCS.len(), 42);
    let unique: std::collections::HashSet<_> = PROJECT_SERVICE_RPCS.iter().collect();
    assert_eq!(unique.len(), 42);
}
