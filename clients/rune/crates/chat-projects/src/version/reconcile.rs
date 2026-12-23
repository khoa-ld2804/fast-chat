#[derive(Debug, Clone, PartialEq, Eq)]
pub enum VersionCheck<T> {
    Ok,
    Missing,
    Stale { current: T, current_version: i64 },
}

/// Client-side stale-write pre-check before issuing a versioned RPC.
pub fn check_base_version<T: Clone>(
    entity: Option<&T>,
    version_of: impl Fn(&T) -> i64,
    base_version: i64,
) -> VersionCheck<T> {
    let Some(entity) = entity else {
        return VersionCheck::Missing;
    };
    let current = version_of(entity);
    if current != base_version {
        VersionCheck::Stale {
            current: entity.clone(),
            current_version: current,
        }
    } else {
        VersionCheck::Ok
    }
}

/// Reconcile a versioned entity after a pending optimistic mutation:
/// server snapshot version > base wins; if server version == base and a
/// pending optimistic copy exists, keep the optimistic copy.
pub fn reconcile_versioned<T: Clone>(
    server: T,
    server_version: i64,
    base_version: i64,
    optimistic: Option<T>,
) -> T {
    if let Some(optimistic) = optimistic {
        if server_version == base_version {
            return optimistic;
        }
    }
    server
}
