//! Interactive controls: buttons, icon buttons, switches, checkboxes, keycaps,
//! badges, tabs, segmented controls, dropdown menus, spinners and skeletons.
//!
//! All builders return a detached [`El`]; call sites attach `.key(...)` and
//! `.on_press(...)` (Rune closures erase the host state type at the call site,
//! so the kit never stores callbacks and avoids handler lifetime pitfalls).

mod buttons;
mod feedback;
mod navigation;
mod overlay;
mod toggles;

pub use buttons::{
    Button, ButtonSize, ButtonVariant, IconButton, IconButtonSize, IconButtonVariant, button,
    icon_button,
};
pub use feedback::{
    ProgressBarSize, SpinnerSize, progress_bar, progress_bar_sized, skeleton, skeleton_circle,
    skeleton_row, spinner,
};
pub use navigation::{
    SegmentedSize, Tab, TabsSize, badge, count_badge, segment_item, segment_item_sized,
    segmented_track, status_badge, tab_item, tab_item_sized, tabs, tabs_sized,
};
pub use overlay::{MenuItem, dropdown, menu_item, menu_panel};
pub use toggles::{
    CheckboxState, KbdSize, SwitchSize, checkbox, checkbox_state, kbd, kbd_sized, switch,
    switch_row, switch_row_sized, switch_sized,
};
