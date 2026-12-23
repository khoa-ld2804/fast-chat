use super::*;

pub trait ProjectsHost: 'static {
    fn projects(&self) -> &ProjectsState;
    fn projects_mut(&mut self) -> &mut ProjectsState;

    fn apply_action(&mut self, action: ProjectsAction) {
        self.projects_mut().apply_action(action);
    }

    fn queue_command(&mut self, command: crate::controller::ProjectsCommand) {
        self.projects_mut().queue_command(command);
    }

    fn refresh(&mut self) {
        self.projects_mut().refresh();
    }

    fn optimistic_move_task(
        &mut self,
        movement: crate::ordering::OrderedTaskMove,
    ) -> Result<crate::ordering::MovePlan, crate::ordering::MovePlanError> {
        self.projects_mut().optimistic_move_task(movement)
    }

    fn queue_delete_comment(&mut self, comment_id: String, base_version: i64, author_id: String) {
        self.projects_mut()
            .queue_delete_comment(comment_id, base_version, author_id);
    }
}

impl ProjectsHost for ProjectsState {
    fn projects(&self) -> &ProjectsState {
        self
    }
    fn projects_mut(&mut self) -> &mut ProjectsState {
        self
    }
}

/// Root Rune view over `ProjectsState` (uses `cx.system_dark()` + stored
/// palette).
pub fn view(state: &ProjectsState, cx: &mut Cx<ProjectsState>) -> El {
    let (width, _height) = cx.window_size();
    let compact = width < scale::COMPACT_BREAKPOINT;
    let t = state.tokens(cx.system_dark());
    let [top, right, bottom, left] = cx.safe_area();
    let bottom_pad = bottom.max(cx.keyboard_inset());
    col()
        .key("projects-root")
        .w_full()
        .h_full()
        .fill(t.surface_0)
        .shape(t.paper_shape())
        .pt(top)
        .pr(right)
        .pb(bottom_pad)
        .pl(left)
        .child(view_with::<ProjectsState>(state, &t, compact))
}

/// Pure host-generic view entrypoint given explicit tokens + compact flag.
pub fn view_with<S: ProjectsHost>(host: &S, t: &ChatTokens, compact: bool) -> El {
    let state = host.projects();
    let body = match &state.route {
        ProjectsRoute::Home => home_view(host, t, compact),
        ProjectsRoute::MyTasks => my_tasks_view(host, t, compact),
        ProjectsRoute::Project(_) => project_view(host, t, compact),
    };
    let mut root = col().key("projects-view").w_full().h_full().min_h(0.0);
    if matches!(state.route, ProjectsRoute::Home | ProjectsRoute::MyTasks) {
        root = root.child(nav_bar(host, t, compact));
    }
    if let Some(note) = &state.announcement {
        root = root.child(banner(
            t,
            "projects-announcement",
            note,
            t.accent_soft,
            t.accent_text,
        ));
    }
    if state.offline {
        root = root.child(banner(
            t,
            "offline-banner",
            "Offline — queued changes will replay when connected.",
            t.surface_2,
            t.warning,
        ));
    }
    root = root.child(
        col()
            .key("projects-body")
            .w_full()
            .grow(1.0)
            .min_h(0.0)
            .child(body),
    );
    if state.overlay != Overlay::None {
        root = root.child(overlay_view(host, t, compact));
    }
    root
}
