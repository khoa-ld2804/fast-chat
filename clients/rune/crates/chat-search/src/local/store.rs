//! Store-derived local corpus documents and convenience search entrypoint.

use chat_core::proto;
use chat_core::store::ChatStore;

use crate::model::{SearchDocument, SearchKind, SearchResult, author_name_map, timestamp_ms};
use crate::text::plain_text_from_markdown;

use super::format::{file_kind_label, room_kind_label};
use super::index::{LocalSearchOptions, build_search_index};
use super::search::search_index_with_fallback;

fn room_label(room: &proto::Room) -> String {
    let raw = room.name.trim();
    let raw = if raw.is_empty() {
        room.id.as_str()
    } else {
        raw
    };
    if raw.starts_with('#') || raw.starts_with('@') {
        return raw.to_owned();
    }
    let direct = room.kind == proto::RoomKind::Direct as i32 || room.id.starts_with("dm-");
    if direct {
        format!("@{raw}")
    } else {
        format!("#{raw}")
    }
}

fn room_kind_id(room: &proto::Room) -> Option<String> {
    match room.kind {
        x if x == proto::RoomKind::Direct as i32 => Some("direct".into()),
        x if x == proto::RoomKind::Forum as i32 => Some("forum".into()),
        x if x == proto::RoomKind::Document as i32 => Some("document".into()),
        x if x == proto::RoomKind::Group as i32 => Some("text".into()),
        _ => None,
    }
}

fn attachment_file_kind(attachment: &proto::Attachment) -> String {
    let content_type = attachment.content_type.to_ascii_lowercase();
    let filename = attachment.filename.to_ascii_lowercase();
    if content_type.starts_with("image/")
        || [".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif"]
            .iter()
            .any(|ext| filename.ends_with(ext))
    {
        "image".into()
    } else if content_type.starts_with("audio/")
        || [".ogg", ".mp3", ".m4a", ".wav", ".opus"]
            .iter()
            .any(|ext| filename.ends_with(ext))
    {
        "voice".into()
    } else {
        "file".into()
    }
}

/// Build local searchable documents from the already-loaded native store
/// (rooms, cached messages, attachments) plus optional directory users.
///
/// Deleted/tombstoned messages are excluded from message and file docs.
pub fn documents_from_store(store: &ChatStore, users: &[proto::User]) -> Vec<SearchDocument> {
    let names = author_name_map(users);
    let mut docs = Vec::<SearchDocument>::new();

    for room in store.rooms() {
        let label = room_label(room);
        let room_doc = SearchDocument {
            id: format!("room:{}", room.id),
            kind: SearchKind::Room,
            title: if room.name.trim().is_empty() {
                room.id.clone()
            } else {
                room.name.clone()
            },
            body: room.topic.clone(),
            meta: room_kind_id(room).map(|kind| room_kind_label(&kind).to_owned()),
            room_id: Some(room.id.clone()),
            room_label: Some(label.clone()),
            workspace_id: (!room.workspace_id.is_empty()).then(|| room.workspace_id.clone()),
            room_kind: room_kind_id(room),
            text: Some(room.topic.clone()),
            ..SearchDocument::default()
        };
        docs.push(room_doc);

        for message in store.messages(&room.id) {
            if message.deleted_at.is_some() {
                continue;
            }
            let author_name = names
                .get(&message.sender_id)
                .cloned()
                .unwrap_or_else(|| "Unknown member".to_owned());
            let created_at_ms = timestamp_ms(message.created_at.as_ref());
            let has_attachment = !message.attachments.is_empty();
            // Local corpus mirrors web: index flattened plain text, never raw
            // Markdown (`**bold**`, links, fences) and omit empty-plain docs.
            let plain = plain_text_from_markdown(&message.text);
            if !plain.trim().is_empty() {
                docs.push(SearchDocument::message(
                    format!("message:{}", message.id),
                    room.id.clone(),
                    label.clone(),
                    message.sender_id.clone(),
                    author_name.clone(),
                    plain,
                    created_at_ms.unwrap_or(0),
                    has_attachment,
                ));
                if let Some(doc) = docs.last_mut() {
                    doc.created_at_ms = created_at_ms;
                    doc.workspace_id =
                        (!room.workspace_id.is_empty()).then(|| room.workspace_id.clone());
                }
            }

            for attachment in &message.attachments {
                let file_kind = attachment_file_kind(attachment);
                let filename = if attachment.filename.trim().is_empty() {
                    "Attachment".to_owned()
                } else {
                    attachment.filename.clone()
                };
                let created = timestamp_ms(attachment.created_at.as_ref()).or(created_at_ms);
                docs.push(SearchDocument {
                    id: format!("file:{}", attachment.id),
                    kind: SearchKind::File,
                    title: filename.clone(),
                    body: format!("Shared in {label} by {author_name}"),
                    meta: Some(format!("{label} · {}", file_kind_label(&file_kind))),
                    room_id: Some(room.id.clone()),
                    room_label: Some(label.clone()),
                    workspace_id: (!room.workspace_id.is_empty())
                        .then(|| room.workspace_id.clone()),
                    author_id: Some(message.sender_id.clone()),
                    author_name: Some(author_name.clone()),
                    created_at_ms: created,
                    has_attachment: true,
                    text: Some(filename),
                    message_id: Some(message.id.clone()),
                    file_kind: Some(file_kind),
                    ..SearchDocument::default()
                });
            }
        }
    }

    for user in users {
        let name = if !user.display_name.trim().is_empty() {
            user.display_name.trim().to_owned()
        } else if !user.handle.trim().is_empty() {
            user.handle.trim().to_owned()
        } else {
            user.id.clone()
        };
        let mut body_parts = Vec::new();
        if !user.handle.trim().is_empty() {
            body_parts.push(format!("@{}", user.handle.trim().trim_start_matches('@')));
        }
        if !user.team.trim().is_empty() {
            body_parts.push(user.team.trim().to_owned());
        }
        docs.push(SearchDocument {
            id: format!("person:{}", user.id),
            kind: SearchKind::Person,
            title: name.clone(),
            body: body_parts.join(" · "),
            meta: (!user.team.trim().is_empty()).then(|| user.team.trim().to_owned()),
            author_id: Some(user.id.clone()),
            author_name: Some(name.clone()),
            text: Some(name),
            ..SearchDocument::default()
        });
    }

    docs
}

/// Search the already-loaded store (convenience for callers that rebuild the
/// local index per query; callers with large stores should cache the index).
pub fn search_store(
    store: &ChatStore,
    users: &[proto::User],
    query: &str,
    options: &LocalSearchOptions,
) -> Vec<SearchResult> {
    let index = build_search_index(documents_from_store(store, users));
    search_index_with_fallback(&index, query, options)
}
