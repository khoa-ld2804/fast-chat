package projects

import (
	"fmt"
	"time"

	"google.golang.org/protobuf/types/known/timestamppb"

	chatv1 "example.com/chat/gen/go/chat/v1"
)

type sectionRow struct {
	ID        string
	ProjectID string
	Name      string
	Kind      int16
	Rank      string
	Version   int64
	CreatedAt time.Time
	UpdatedAt time.Time
}

const sectionColumns = `id, project_id, name, kind, rank, version, created_at, updated_at`

func scanSection(row interface{ Scan(...any) error }) (sectionRow, error) {
	var r sectionRow
	err := row.Scan(&r.ID, &r.ProjectID, &r.Name, &r.Kind, &r.Rank, &r.Version, &r.CreatedAt, &r.UpdatedAt)
	return r, err
}

func (r sectionRow) proto() *chatv1.ProjectSection {
	return &chatv1.ProjectSection{
		Id:        r.ID,
		ProjectId: r.ProjectID,
		Name:      r.Name,
		Kind:      chatv1.SectionKind(r.Kind),
		Rank:      r.Rank,
		Version:   r.Version,
		CreatedAt: timestamppb.New(r.CreatedAt),
		UpdatedAt: timestamppb.New(r.UpdatedAt),
	}
}

type labelRow struct {
	ID        string
	ProjectID string
	Name      string
	Tone      int16
	Version   int64
	CreatedAt time.Time
	UpdatedAt time.Time
}

const labelColumns = `id, project_id, name, tone, version, created_at, updated_at`

func scanLabel(row interface{ Scan(...any) error }) (labelRow, error) {
	var r labelRow
	err := row.Scan(&r.ID, &r.ProjectID, &r.Name, &r.Tone, &r.Version, &r.CreatedAt, &r.UpdatedAt)
	return r, err
}

func (r labelRow) proto() *chatv1.Label {
	return &chatv1.Label{
		Id:        r.ID,
		ProjectId: r.ProjectID,
		Name:      r.Name,
		Tone:      chatv1.LabelTone(r.Tone),
		Version:   r.Version,
		CreatedAt: timestamppb.New(r.CreatedAt),
		UpdatedAt: timestamppb.New(r.UpdatedAt),
	}
}

type memberRow struct {
	ProjectID   string
	UserID      string
	Role        int16
	JoinedAt    time.Time
	DisplayName string
	Handle      string
	AvatarURL   string
}

func (r memberRow) proto() *chatv1.ProjectMember {
	return &chatv1.ProjectMember{
		ProjectId:   r.ProjectID,
		UserId:      r.UserID,
		Role:        chatv1.ProjectMemberRole(r.Role),
		JoinedAt:    timestamppb.New(r.JoinedAt),
		DisplayName: r.DisplayName,
		Handle:      r.Handle,
		AvatarUrl:   r.AvatarURL,
	}
}

type taskRow struct {
	ID          string
	ProjectID   string
	ProjectKey  string
	Number      int64
	SectionID   string
	Title       string
	Description string
	AssigneeID  *string
	Priority    int16
	DueDate     *time.Time
	Rank        string
	CompletedAt *time.Time
	Version     int64
	CreatedBy   string
	CreatedAt   time.Time
	UpdatedAt   time.Time
	DeletedAt   *time.Time
	LabelIDs    []string
	Watching    bool
}

const taskColumnsNoAlias = `t.id, t.project_id, p.key, t.number, t.section_id, t.title,
	t.description_markdown, t.assignee_id, t.priority, t.due_date, t.rank, t.completed_at,
	t.version, t.created_by, t.created_at, t.updated_at, t.deleted_at,
	COALESCE((SELECT array_agg(tl.label_id ORDER BY tl.label_id) FROM project_task_labels tl WHERE tl.task_id = t.id), '{}')`

func scanTask(row interface{ Scan(...any) error }) (taskRow, error) {
	var r taskRow
	err := row.Scan(&r.ID, &r.ProjectID, &r.ProjectKey, &r.Number, &r.SectionID, &r.Title,
		&r.Description, &r.AssigneeID, &r.Priority, &r.DueDate, &r.Rank, &r.CompletedAt,
		&r.Version, &r.CreatedBy, &r.CreatedAt, &r.UpdatedAt, &r.DeletedAt, &r.LabelIDs)
	return r, err
}

func (r taskRow) proto() *chatv1.Task {
	out := &chatv1.Task{
		Id:                  r.ID,
		ProjectId:           r.ProjectID,
		ProjectKey:          r.ProjectKey,
		Number:              r.Number,
		TaskRef:             fmt.Sprintf("%s-%d", r.ProjectKey, r.Number),
		SectionId:           r.SectionID,
		Title:               r.Title,
		DescriptionMarkdown: r.Description,
		Priority:            chatv1.TaskPriority(r.Priority),
		LabelIds:            r.LabelIDs,
		CreatedBy:           r.CreatedBy,
		Rank:                r.Rank,
		Version:             r.Version,
		CreatedAt:           timestamppb.New(r.CreatedAt),
		UpdatedAt:           timestamppb.New(r.UpdatedAt),
		Watching:            r.Watching,
	}
	if r.AssigneeID != nil {
		out.AssigneeId = *r.AssigneeID
	}
	if r.DueDate != nil {
		out.DueDate = r.DueDate.Format("2006-01-02")
	}
	if r.CompletedAt != nil {
		out.CompletedAt = timestamppb.New(*r.CompletedAt)
	}
	if r.DeletedAt != nil {
		out.DeletedAt = timestamppb.New(*r.DeletedAt)
	}
	return out
}

type checklistRow struct {
	ID        string
	TaskID    string
	Text      string
	Done      bool
	Rank      string
	Version   int64
	CreatedAt time.Time
	UpdatedAt time.Time
}

const checklistColumns = `id, task_id, text, done, rank, version, created_at, updated_at`

func scanChecklist(row interface{ Scan(...any) error }) (checklistRow, error) {
	var r checklistRow
	err := row.Scan(&r.ID, &r.TaskID, &r.Text, &r.Done, &r.Rank, &r.Version, &r.CreatedAt, &r.UpdatedAt)
	return r, err
}

func (r checklistRow) proto() *chatv1.ChecklistItem {
	return &chatv1.ChecklistItem{
		Id:        r.ID,
		TaskId:    r.TaskID,
		Text:      r.Text,
		Done:      r.Done,
		Rank:      r.Rank,
		Version:   r.Version,
		CreatedAt: timestamppb.New(r.CreatedAt),
		UpdatedAt: timestamppb.New(r.UpdatedAt),
	}
}

type commentRow struct {
	ID              string
	TaskID          string
	AuthorID        string
	Body            string
	Version         int64
	ClientCommentID string
	CreatedAt       time.Time
	EditedAt        *time.Time
	DeletedAt       *time.Time
	AuthorName      string
	AuthorHandle    string
	AuthorAvatar    string
}

const commentColumns = `c.id, c.task_id, c.author_id, c.body_markdown, c.version,
	c.client_comment_id, c.created_at, c.edited_at, c.deleted_at,
	u.display_name, u.handle, u.avatar_url`

func scanComment(row interface{ Scan(...any) error }) (commentRow, error) {
	var r commentRow
	err := row.Scan(&r.ID, &r.TaskID, &r.AuthorID, &r.Body, &r.Version,
		&r.ClientCommentID, &r.CreatedAt, &r.EditedAt, &r.DeletedAt,
		&r.AuthorName, &r.AuthorHandle, &r.AuthorAvatar)
	return r, err
}

func (r commentRow) proto() *chatv1.TaskComment {
	out := &chatv1.TaskComment{
		Id:                r.ID,
		TaskId:            r.TaskID,
		AuthorId:          r.AuthorID,
		BodyMarkdown:      r.Body,
		Version:           r.Version,
		ClientCommentId:   r.ClientCommentID,
		CreatedAt:         timestamppb.New(r.CreatedAt),
		AuthorDisplayName: r.AuthorName,
		AuthorHandle:      r.AuthorHandle,
		AuthorAvatarUrl:   r.AuthorAvatar,
	}
	if r.EditedAt != nil {
		out.EditedAt = timestamppb.New(*r.EditedAt)
	}
	if r.DeletedAt != nil {
		out.DeletedAt = timestamppb.New(*r.DeletedAt)
	}
	return out
}

type linkRow struct {
	ID        string
	TaskID    string
	Kind      int16
	RefID     *string
	URL       *string
	CreatedBy string
	CreatedAt time.Time
}

const linkColumns = `id, task_id, kind, ref_id, url, created_by, created_at`

func scanLink(row interface{ Scan(...any) error }) (linkRow, error) {
	var r linkRow
	err := row.Scan(&r.ID, &r.TaskID, &r.Kind, &r.RefID, &r.URL, &r.CreatedBy, &r.CreatedAt)
	return r, err
}

type notificationRow struct {
	ID          string
	UserID      string
	WorkspaceID string
	Kind        int16
	ProjectID   *string
	TaskID      *string
	CommentID   *string
	ActorID     *string
	CreatedAt   time.Time
	ReadAt      *time.Time
	Version     int64
}

const notificationColumns = `SELECT id, user_id, workspace_id, kind, project_id, task_id,
	comment_id, actor_id, created_at, read_at, version`

func (r *notificationRow) scanDest() []any {
	return []any{&r.ID, &r.UserID, &r.WorkspaceID, &r.Kind, &r.ProjectID, &r.TaskID,
		&r.CommentID, &r.ActorID, &r.CreatedAt, &r.ReadAt, &r.Version}
}

func (r notificationRow) proto() *chatv1.Notification {
	out := &chatv1.Notification{
		Id:          r.ID,
		UserId:      r.UserID,
		WorkspaceId: r.WorkspaceID,
		Kind:        chatv1.NotificationKind(r.Kind),
		CreatedAt:   timestamppb.New(r.CreatedAt),
		Version:     r.Version,
	}
	if r.ProjectID != nil {
		out.ProjectId = *r.ProjectID
	}
	if r.TaskID != nil {
		out.TaskId = *r.TaskID
	}
	if r.CommentID != nil {
		out.CommentId = *r.CommentID
	}
	if r.ActorID != nil {
		out.ActorId = *r.ActorID
	}
	if r.ReadAt != nil {
		out.ReadAt = timestamppb.New(*r.ReadAt)
	}
	return out
}
