use super::*;

/// Merge ListTasks pages by id (dedupe + higher version wins).
pub fn merge_tasks(existing: &[Task], incoming: &[Task]) -> Vec<Task> {
    let mut map: BTreeMap<String, Task> = BTreeMap::new();
    for t in existing {
        map.insert(t.id.clone(), t.clone());
    }
    for t in incoming {
        let replace = match map.get(&t.id) {
            None => true,
            Some(prior) => t.version >= prior.version,
        };
        if replace {
            map.insert(t.id.clone(), t.clone());
        }
    }
    let mut out: Vec<Task> = map.into_values().collect();
    out.sort_by(|a, b| compare_rank(&a.rank, &a.id, &b.rank, &b.id));
    out
}

pub fn merge_comments(
    existing: &[chat_core::proto::TaskComment],
    incoming: &[chat_core::proto::TaskComment],
) -> Vec<chat_core::proto::TaskComment> {
    let mut map: BTreeMap<String, chat_core::proto::TaskComment> = BTreeMap::new();
    for c in existing {
        map.insert(c.id.clone(), c.clone());
    }
    for c in incoming {
        let replace = match map.get(&c.id) {
            None => true,
            Some(prior) => c.version >= prior.version,
        };
        if replace {
            map.insert(c.id.clone(), c.clone());
        }
    }
    let mut out: Vec<_> = map.into_values().collect();
    out.sort_by(|a, b| {
        let ta = crate::date::timestamp_to_ms(a.created_at.as_ref());
        let tb = crate::date::timestamp_to_ms(b.created_at.as_ref());
        ta.cmp(&tb).then_with(|| a.id.cmp(&b.id))
    });
    out
}

pub fn local_today() -> String {
    local_today_iso()
}
