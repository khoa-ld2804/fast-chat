//! Appearance preferences: local design settings, option metadata and the
//! exact `SessionService.GetPreferences` / `UpdatePreferences` contract
//! (proto `AppearancePreferences`, docs/10 §3.11).

mod bounds;
mod options;
mod preferences;
mod validation;

pub use bounds::*;
pub use options::*;
pub use preferences::*;
pub use validation::*;
