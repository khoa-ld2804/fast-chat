//! Pure hierarchy/dependency invariants reserved for PM v2.
//!
//! Proto truth for PM v1 (`proto/chat/v1/chat.proto`) has no parent-task,
//! dependency, calendar, or recurring-task RPCs; docs/13 lists those as PM v2.
//! These validators keep the client-side invariants ready without inventing
//! wire fields: subtasks form a forest (no self-parent, no cycles, bounded
//! depth) and dependency edges form a DAG (no self/duplicate edges, no cycles).

use std::collections::{HashMap, HashSet};

pub const MAX_SUBTASK_DEPTH: usize = 4;

#[derive(Debug, Clone, PartialEq, Eq)]
#[allow(dead_code)] // kept for PM v2 validators; not all variants used in v1
pub enum HierarchyError {
    SelfParent,
    Cycle,
    DepthExceeded,
    DuplicateEdge,
    SelfDependency,
    UnknownNode(String),
}

/// Validate setting `task_id`'s parent to `parent_id` (`None` clears parent).
/// `parents` maps task id → parent task id.
pub fn validate_parent_change(
    parents: &HashMap<String, String>,
    task_id: &str,
    parent_id: Option<&str>,
) -> Result<(), HierarchyError> {
    let Some(parent_id) = parent_id else {
        return Ok(());
    };
    if parent_id == task_id {
        return Err(HierarchyError::SelfParent);
    }
    let mut current = Some(parent_id);
    let mut depth = 1usize;
    let mut seen: HashSet<&str> = HashSet::new();
    seen.insert(task_id);
    while let Some(node) = current {
        if node == task_id {
            return Err(HierarchyError::Cycle);
        }
        if !seen.insert(node) {
            return Err(HierarchyError::Cycle);
        }
        if depth > MAX_SUBTASK_DEPTH {
            return Err(HierarchyError::DepthExceeded);
        }
        current = parents.get(node).map(String::as_str);
        depth += 1;
    }
    Ok(())
}

/// Check the full parent map: acyclic, no self-parents, depth bounded.
pub fn validate_parent_map(parents: &HashMap<String, String>) -> Result<(), HierarchyError> {
    for (task_id, parent_id) in parents {
        if task_id == parent_id {
            return Err(HierarchyError::SelfParent);
        }
    }
    for task_id in parents.keys() {
        let mut current = parents.get(task_id);
        let mut depth = 0usize;
        let mut seen: HashSet<&str> = HashSet::new();
        while let Some(node) = current {
            if !seen.insert(node) {
                return Err(HierarchyError::Cycle);
            }
            depth += 1;
            if depth > MAX_SUBTASK_DEPTH {
                return Err(HierarchyError::DepthExceeded);
            }
            current = parents.get(node);
        }
    }
    Ok(())
}

/// `edges` are (blocker, blocked): blocker must finish before blocked.
pub fn validate_dependency_edge(
    edges: &[(String, String)],
    task_id: &str,
    other_id: &str,
) -> Result<(), HierarchyError> {
    if task_id == other_id {
        return Err(HierarchyError::SelfDependency);
    }
    if edges.iter().any(|(a, b)| a == task_id && b == other_id) {
        return Err(HierarchyError::DuplicateEdge);
    }
    let mut map: HashMap<&str, Vec<&str>> = HashMap::new();
    for (a, b) in edges {
        map.entry(a.as_str()).or_default().push(b.as_str());
    }
    map.entry(task_id).or_default().push(other_id);
    if has_cycle(&map) {
        return Err(HierarchyError::Cycle);
    }
    Ok(())
}

/// Validate a full dependency graph is a DAG.
pub fn validate_dependency_graph(edges: &[(String, String)]) -> Result<(), HierarchyError> {
    let mut map: HashMap<&str, Vec<&str>> = HashMap::new();
    let mut seen: HashSet<(&str, &str)> = HashSet::new();
    for (a, b) in edges {
        if a == b {
            return Err(HierarchyError::SelfDependency);
        }
        if !seen.insert((a.as_str(), b.as_str())) {
            return Err(HierarchyError::DuplicateEdge);
        }
        map.entry(a.as_str()).or_default().push(b.as_str());
    }
    if has_cycle(&map) {
        return Err(HierarchyError::Cycle);
    }
    Ok(())
}

fn has_cycle(graph: &HashMap<&str, Vec<&str>>) -> bool {
    #[derive(Clone, Copy, PartialEq)]
    enum Mark {
        Visiting,
        Done,
    }
    fn visit<'a>(
        node: &'a str,
        graph: &HashMap<&'a str, Vec<&'a str>>,
        marks: &mut HashMap<&'a str, Mark>,
    ) -> bool {
        match marks.get(node) {
            Some(Mark::Visiting) => return true,
            Some(Mark::Done) => return false,
            None => {}
        }
        marks.insert(node, Mark::Visiting);
        let Some(next) = graph.get(node) else {
            marks.insert(node, Mark::Done);
            return false;
        };
        for n in next {
            if visit(n, graph, marks) {
                return true;
            }
        }
        marks.insert(node, Mark::Done);
        false
    }
    let mut marks = HashMap::new();
    graph.keys().any(|node| visit(node, graph, &mut marks))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parent_rules_prevent_self_cycle_and_deep_nesting() {
        let mut parents = HashMap::new();
        parents.insert("a".to_string(), "b".to_string());
        parents.insert("b".to_string(), "c".to_string());
        assert_eq!(
            validate_parent_change(&parents, "a", Some("a")),
            Err(HierarchyError::SelfParent)
        );
        assert_eq!(
            validate_parent_change(&parents, "c", Some("a")),
            Err(HierarchyError::Cycle)
        );
        assert_eq!(validate_parent_change(&parents, "a", Some("c")), Ok(()));
        assert_eq!(validate_parent_change(&parents, "a", None), Ok(()));
        assert!(validate_parent_map(&parents).is_ok());
        let mut deep = HashMap::new();
        for i in 0..6 {
            deep.insert(format!("t{i}"), format!("t{}", i + 1));
        }
        assert_eq!(
            validate_parent_map(&deep),
            Err(HierarchyError::DepthExceeded)
        );
    }

    #[test]
    fn dependency_rules_prevent_self_duplicate_and_cycles() {
        let edges = vec![("a".to_string(), "b".to_string())];
        assert_eq!(
            validate_dependency_edge(&edges, "a", "a"),
            Err(HierarchyError::SelfDependency)
        );
        assert_eq!(
            validate_dependency_edge(&edges, "a", "b"),
            Err(HierarchyError::DuplicateEdge)
        );
        assert_eq!(
            validate_dependency_edge(&edges, "b", "a"),
            Err(HierarchyError::Cycle)
        );
        assert_eq!(validate_dependency_edge(&edges, "b", "c"), Ok(()));
        assert!(validate_dependency_graph(&edges).is_ok());
        let cyclic = vec![
            ("a".to_string(), "b".to_string()),
            ("b".to_string(), "c".to_string()),
            ("c".to_string(), "a".to_string()),
        ];
        assert_eq!(
            validate_dependency_graph(&cyclic),
            Err(HierarchyError::Cycle)
        );
        let dup = vec![
            ("a".to_string(), "b".to_string()),
            ("a".to_string(), "b".to_string()),
        ];
        assert_eq!(
            validate_dependency_graph(&dup),
            Err(HierarchyError::DuplicateEdge)
        );
    }
}
