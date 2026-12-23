//! Fast Chat native settings domain (Rune desktop + mobile).
//!
//! Covers the complete client contract for:
//! - **Themes/appearance** — ten concrete themes (5 palettes × light/dark),
//!   palette metadata/swatches, design options and the exact
//!   `SessionService.Get/UpdatePreferences` validation rules (docs/10 §3.11).
//! - **i18n** — six locales with the web dictionaries plus native settings keys, English
//!   and literal-key fallback, interpolation, plurals and locale formatters.
//! - **Runtime settings** — normalized profile/notifications/privacy/advanced
//!   state persisted at `chat.settings.v1` (lossy load, atomic save).
//! - **RPC adapters** — real `chat_core::ChatRpc` calls for `SessionService`,
//!   `PushService` and `WorkspaceService`; profile/notification/privacy fields
//!   have no server RPC in `proto/chat/v1` and stay local.
//! - **Push** — exact token registration validation, permission/registration
//!   state and inbound payload state.
//! - **Keyboard shortcuts** — scoped registry with conflict detection and the
//!   web send-key strategy.
//! - **UI** — responsive [`view`] (desktop rail + mobile stacked) and pure
//!   [`SettingsState`] / [`Action`] / [`SettingsController`] API.

pub mod appearance;
pub mod error;
pub mod i18n;
pub mod push;
pub mod rpc;
pub mod settings;
pub mod shortcuts;
pub mod state;
pub mod theme;
pub mod view;
pub mod workspace;

pub use appearance::{
    AppearancePreferences, BUBBLE_STYLE_OPTIONS, BubbleStyleId, BubbleStyleOption, DensityId,
    FONT_SIZE_MESSAGE, FONT_SIZE_UI, MessageLayoutId, RADIUS_OPTIONS, RadiusId, RadiusOption,
    SendModeId, TEXT_DENSITY, density_id_for, density_scale, normalize_range,
    normalize_text_density, ui_font_scale, validate_appearance_json_size,
};
pub use error::SettingsError;
pub use i18n::{
    DEFAULT_LOCALE, LOCALE_IDS, LOCALE_OPTIONS, LanguageId, LocaleOption, PluralCategory,
    PluralForms, RelativeTimeUnit, TRANSLATION_KEYS, dictionary, format_compact_number,
    format_date_time, format_list, format_number, format_percent, format_relative_time,
    has_translation, interpolate, is_locale_id, locale_tag, missing_translation_keys,
    plural_category, t, translate, translate_plural, translation_keys, translator,
};
pub use push::{
    PUSH_DEVICE_ID_MAX_CHARS, PUSH_TOKEN_MAX_BYTES, PushPayload, PushPayloadKind, PushPayloadState,
    PushPermission, PushPlatformId, PushRegistration, PushState, is_allowed_deep_link, mask_secret,
    validate_unregister_token,
};
pub use rpc::{
    create_workspace, delete_workspace, get_me, get_preferences, get_workspace, list_sessions,
    list_workspaces, register_push_request, register_push_token, rename_workspace,
    select_workspace, unregister_push_request, unregister_push_token, update_preferences,
    update_preferences_request, update_workspace_general, validate_client_request_id,
};
pub use settings::{
    AdvancedSettings, DmPolicy, NotificationSettings, PresenceStatus, PrivacySettings,
    ProfileSettings, RuntimeSettings, SETTINGS_STORAGE_KEY, normalize_handle,
};
pub use shortcuts::{
    KeyChord, ShortcutAction, ShortcutConflict, ShortcutScope, ShortcutSpec,
    find_shortcut_conflicts, resolve_shortcut, shortcuts, should_send_on_key,
};
pub use state::{
    Action, AdvancedToggle, FileSettingsStorage, MemorySettingsStorage, NotificationToggle,
    PersistedSettings, PrivacyToggle, SETTINGS_SCHEMA_VERSION, SETTINGS_SECTIONS, SecuritySummary,
    SessionSummary, SettingsController, SettingsGroup, SettingsHost, SettingsSection,
    SettingsSectionMeta, SettingsState, StatusMessage, StatusTone, UserProfile,
    group_settings_sections, search_settings_sections,
};
pub use theme::{
    EffectiveTheme, PALETTE_OPTIONS, PaletteId, PaletteOption, SwatchSet, THEMES, ThemeMode,
    ThemeSpec, resolve_theme, resolve_tokens, theme_by_id, theme_for,
};
pub use view::{view, view_host};
pub use workspace::{WORKSPACE_ROLES, WORKSPACE_TONES, WorkspaceGeneralDraft, WorkspaceSettings};
