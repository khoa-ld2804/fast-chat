use super::*;

/* ------------------------------ Home / My Tasks ------------------------------ */

pub(crate) fn home_view<S: ProjectsHost>(host: &S, t: &ChatTokens, compact: bool) -> El {
    let state = host.projects();
    let s = kit_style(t, compact);
    let mut projects: Vec<usize> = (0..state.projects.len())
        .filter(|&i| {
            let p = &state.projects[i];
            p.deleted_at.is_none()
                && (state.include_archived
                    || p.status != chat_core::proto::ProjectStatus::Archived as i32)
        })
        .collect();
    projects.sort_by(|&ia, &ib| {
        let a = &state.projects[ia];
        let b = &state.projects[ib];
        let sa = (a.status == chat_core::proto::ProjectStatus::Archived as i32) as u8;
        let sb = (b.status == chat_core::proto::ProjectStatus::Archived as i32) as u8;
        sa.cmp(&sb)
            .then_with(|| {
                let ua = crate::date::timestamp_to_ms(a.updated_at.as_ref());
                let ub = crate::date::timestamp_to_ms(b.updated_at.as_ref());
                ub.cmp(&ua)
            })
            .then_with(|| {
                let ca = crate::date::timestamp_to_ms(a.created_at.as_ref());
                let cb = crate::date::timestamp_to_ms(b.created_at.as_ref());
                cb.cmp(&ca)
            })
    });
    let mut content = col().w_full().gap(scale::SPACE_3);

    // Active / Archived segmented control matching the web Projects home.
    let active_sel = !state.include_archived;
    let archived_sel = state.include_archived;
    let active_tab = segment_item(&s, "Active", active_sel)
        .key("projects-archived-active")
        .role("tab")
        .label("Active")
        .checked(active_sel)
        .on_press(|s: &mut S| {
            if s.projects().include_archived {
                s.apply_action(ProjectsAction::SetIncludeArchived(false));
                let workspace_id = s.projects().workspace_id.clone();
                s.queue_command(crate::controller::ProjectsCommand::LoadProjects {
                    workspace_id,
                    include_archived: false,
                });
            }
        });
    let archived_tab = segment_item(&s, "Archived", archived_sel)
        .key("projects-toggle-archived")
        .role("tab")
        .label("Toggle archived projects")
        .checked(archived_sel)
        .on_press(|s: &mut S| {
            let next = !s.projects().include_archived;
            s.apply_action(ProjectsAction::SetIncludeArchived(next));
            let workspace_id = s.projects().workspace_id.clone();
            s.queue_command(crate::controller::ProjectsCommand::LoadProjects {
                workspace_id,
                include_archived: next,
            });
        });
    let segmented =
        segmented_track(&s, vec![active_tab, archived_tab]).key("projects-archived-tabs");

    let search = project_search_field(host, t, &s);
    let search = if compact {
        row().w_full().grow(1.0).min_w(0.0).child(search)
    } else {
        row().w(240.0).child(search)
    };
    let mut controls = row()
        .w_full()
        .gap(scale::SPACE_2)
        .items_center()
        .flex_wrap();
    controls = controls.child(segmented).child(search);
    content = content.child(controls);

    let title = if state.include_archived {
        "Archived projects"
    } else {
        "Your projects"
    };
    content = content.child(page_header(
        &s,
        title,
        Some("Turn chat decisions into tracked work with your team."),
        vec![],
    ));

    if let Some(err) = &state.projects_error {
        let retry = kit_button(&s, "Retry", ButtonVariant::Secondary, ButtonSize::Sm)
            .key("projects-retry")
            .on_press(|s: &mut S| {
                s.apply_action(ProjectsAction::ClearError);
                s.refresh();
            });
        let row_el = row()
            .key("projects-error")
            .role("alert")
            .label(err.message.clone())
            .w_full()
            .gap(scale::SPACE_2)
            .items_center()
            .padding(scale::SPACE_3)
            .fill(t.danger_soft)
            .child(
                text(&err.message)
                    .font(s.ui(12.5, 450.0))
                    .color(t.danger)
                    .grow(1.0)
                    .wrap(),
            )
            .child(retry);
        content = content.child(s.border(s.radius(row_el, Radius::Md), kit::BorderKind::Subtle));
    }
    if state.projects_loading && projects.is_empty() {
        content = content.child(
            col()
                .key("projects-loading")
                .w_full()
                .gap(scale::SPACE_2)
                .child(kit::skeleton_row(&s))
                .child(kit::skeleton_row(&s)),
        );
    }
    let query = state.drafts.project_search.text.trim().to_lowercase();
    let visible: Vec<usize> = projects
        .into_iter()
        .filter(|&i| {
            let p = &state.projects[i];
            query.is_empty()
                || p.name.to_lowercase().contains(&query)
                || p.key.to_lowercase().contains(&query)
        })
        .collect();
    if visible.is_empty() && !state.projects_loading && state.projects_error.is_none() {
        content = content.child(empty_state(
            &s,
            Some(icons::FOLDER),
            "No projects yet",
            Some("Create a project to start turning chat decisions into tracked work."),
            None,
            EmptySize::Sm,
        ));
    }
    let visible_key = Rc::new(visible);
    let visible_build = Rc::clone(&visible_key);
    let tokens = *t;
    let list = col()
        .key("projects-list")
        .w_full()
        .gap(scale::SPACE_2)
        .growth(GrowthSpec::default())
        .virtual_keep_mounted_up_to(24)
        .virtual_rows_key_with(
            visible_key.len(),
            if compact { 76.0 } else { 72.0 },
            move |s: &S, index, emit| match visible_key.get(index) {
                Some(&project_index) => match s.projects().projects.get(project_index) {
                    Some(project) => stack_key("project-row-", &project.id, emit),
                    None => stack_index_key("project-row-missing-", index, emit),
                },
                None => stack_index_key("project-row-missing-", index, emit),
            },
            move |s: &S, index| {
                let Some(&project_index) = visible_build.get(index) else {
                    return col().w_full().h(0.0);
                };
                let state = s.projects();
                let Some(project) = state.projects.get(project_index) else {
                    return col().w_full().h(0.0);
                };
                project_row::<S>(s, &tokens, project, compact)
            },
        );
    content = content.child(list);
    centered_page("projects-home", t, compact, content)
}

pub(crate) fn project_row<S: ProjectsHost>(
    host: &S,
    t: &ChatTokens,
    project: &Project,
    compact: bool,
) -> El {
    let state = host.projects();
    let s = kit_style(t, compact);
    let archived = project.status == chat_core::proto::ProjectStatus::Archived as i32;
    let private = project.visibility == chat_core::proto::ProjectVisibility::Private as i32;
    let id = project.id.clone();
    let title_row = {
        let mut tr = row()
            .w_full()
            .gap(scale::SPACE_2)
            .items_center()
            .flex_wrap();
        tr = tr.child(
            text(&project.name)
                .font(s.ui(13.5, 600.0))
                .color(t.text_primary)
                .truncate(),
        );
        if private {
            tr = tr.child(badge(&s, "Private", Tone::Neutral));
        }
        if archived {
            tr = tr.child(badge(&s, "Archived", Tone::Neutral));
        }
        tr
    };
    let mut meta = row()
        .w_full()
        .gap(scale::SPACE_2)
        .items_center()
        .flex_wrap();
    meta = meta.child(
        text(format!(
            "{} open {}",
            project.open_task_count,
            if project.open_task_count == 1 {
                "task"
            } else {
                "tasks"
            }
        ))
        .font(s.mono(10.5, 450.0))
        .color(t.text_tertiary),
    );
    if project.updated_at.is_some() {
        meta = meta.child(
            text(format!(
                "Updated {}",
                timestamp_to_iso_date(project.updated_at.as_ref())
            ))
            .font(s.ui(11.5, 400.0))
            .color(t.text_tertiary),
        );
    }
    let mut right = row().items_center().gap(scale::SPACE_2);
    if !project.lead_id.is_empty() {
        let lead = state
            .workspace
            .as_ref()
            .and_then(|w| w.members.iter().find(|m| m.user_id == project.lead_id))
            .map(|m| {
                if m.display_name.is_empty() {
                    "?".to_string()
                } else {
                    initials_of(&m.display_name)
                }
            })
            .unwrap_or_else(|| "?".to_string());
        right = right.child(avatar(&s, lead, kit::AvatarSize::Sm, None, true));
    }
    right = right.child(icon(icons::CHEVRON_RIGHT, 15.0).color(t.text_tertiary));
    let inner = row()
        .w_full()
        .h(if compact { 68.0 } else { 64.0 })
        .px(scale::SPACE_3)
        .py(0.0)
        .gap(scale::SPACE_3)
        .items_center()
        .child(badge(&s, project.key.clone(), Tone::Neutral))
        .child(
            col()
                .grow(1.0)
                .min_w(0.0)
                .gap(2.0)
                .child(title_row)
                .child(meta),
        )
        .child(right);
    Card::new()
        .variant(CardVariant::Elevated)
        .padding(CardPadding::None)
        .gap(0.0)
        .build(&s)
        .key(format!("project-row-{}", project.id))
        .role("button")
        .label(format!("Open project {}", project.name))
        .w_full()
        .corners(s.corners(Radius::Md))
        .hover(t.surface_2)
        .on_press(move |s: &mut S| {
            s.apply_action(ProjectsAction::OpenProject(id.clone()));
        })
        .child(inner)
}
