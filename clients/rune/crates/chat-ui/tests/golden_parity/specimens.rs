//! Dispatcher mapping canonical component IDs to their golden specimens.

use rune::El;

use super::state::GoldenState;
use super::{
    specimens_controls, specimens_forms, specimens_forum, specimens_media, specimens_overlays,
    specimens_rich,
};

pub(super) fn component_body(id: &str, st: &GoldenState) -> El {
    if let Some(body) = specimens_controls::body(id, st) {
        return body;
    }
    if let Some(body) = specimens_forms::body(id, st) {
        return body;
    }
    if let Some(body) = specimens_media::body(id, st) {
        return body;
    }
    if let Some(body) = specimens_overlays::body(id, st) {
        return body;
    }
    if let Some(body) = specimens_forum::body(id, st) {
        return body;
    }
    if let Some(body) = specimens_rich::body(id, st) {
        return body;
    }
    panic!("no golden specimen for component {id}");
}
