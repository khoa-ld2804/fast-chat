package projects

import (
	"context"
	"errors"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"
	"google.golang.org/protobuf/types/known/timestamppb"

	chatv1 "example.com/chat/gen/go/chat/v1"
)

func (s *Service) loadChecklist(ctx context.Context, q interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
}, taskID string) ([]*chatv1.ChecklistItem, error) {
	rows, err := q.Query(ctx, `SELECT `+checklistColumns+` FROM project_checklist_items WHERE task_id = $1 ORDER BY rank COLLATE "C", id`, taskID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []*chatv1.ChecklistItem{}
	for rows.Next() {
		r, err := scanChecklist(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, r.proto())
	}
	return out, rows.Err()
}

func (s *Service) loadLinkRows(ctx context.Context, q interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
}, taskID string) ([]linkRow, error) {
	rows, err := q.Query(ctx, `SELECT `+linkColumns+` FROM project_task_links WHERE task_id = $1 ORDER BY created_at, id`, taskID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []linkRow{}
	for rows.Next() {
		r, err := scanLink(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Service) loadTaskLabels(ctx context.Context, q interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
}, taskID string) ([]labelRow, error) {
	rows, err := q.Query(ctx, `
		SELECT l.id, l.project_id, l.name, l.tone, l.version, l.created_at, l.updated_at
		FROM project_task_labels tl JOIN project_labels l ON l.id = tl.label_id
		WHERE tl.task_id = $1 ORDER BY lower(l.name), l.id`, taskID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []labelRow{}
	for rows.Next() {
		r, err := scanLabel(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Service) loadTaskAttachments(ctx context.Context, q interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
}, taskID string) ([]*chatv1.TaskAttachment, error) {
	rows, err := q.Query(ctx, `
		SELECT ta.task_id, COALESCE(ta.added_by, ''), ta.created_at,
		       a.id, a.filename, a.content_type, a.size, a.status, a.object_key, a.created_at
		FROM project_task_attachments ta JOIN attachments a ON a.id = ta.attachment_id
		WHERE ta.task_id = $1 ORDER BY ta.created_at, a.id`, taskID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []*chatv1.TaskAttachment{}
	for rows.Next() {
		var (
			taskID, addedBy, id, filename, contentType, objectKey string
			createdAt, attCreatedAt                               time.Time
			size                                                  int64
			status                                                int16
		)
		if err := rows.Scan(&taskID, &addedBy, &createdAt, &id, &filename, &contentType, &size, &status, &objectKey, &attCreatedAt); err != nil {
			return nil, err
		}
		att := &chatv1.Attachment{
			Id:          id,
			Filename:    filename,
			ContentType: contentType,
			Size:        uint64(size),
			Status:      chatv1.AttachmentStatus(status),
			CreatedAt:   timestamppb.New(attCreatedAt),
		}
		if status == int16(chatv1.AttachmentStatus_ATTACHMENT_STATUS_READY) && s.presign != nil {
			att.DownloadUrl = s.presign(ctx, objectKey)
		}
		out = append(out, &chatv1.TaskAttachment{
			TaskId:     taskID,
			Attachment: att,
			AddedBy:    addedBy,
			CreatedAt:  timestamppb.New(createdAt),
		})
	}
	return out, rows.Err()
}

func (s *Service) GetTask(ctx context.Context, req *connect.Request[chatv1.GetTaskRequest]) (*connect.Response[chatv1.TaskDetail], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	project, task, err := s.loadTaskRead(ctx, s.st.DB(), p.UserID, req.Msg.TaskId)
	if err != nil {
		return nil, err
	}
	s.withWatch(ctx, s.st.DB(), p.UserID, &task)
	labels, err := s.loadTaskLabels(ctx, s.st.DB(), task.ID)
	if err != nil {
		return nil, storageErr(err)
	}
	checklist, err := s.loadChecklist(ctx, s.st.DB(), task.ID)
	if err != nil {
		return nil, storageErr(err)
	}
	linkRows, err := s.loadLinkRows(ctx, s.st.DB(), task.ID)
	if err != nil {
		return nil, storageErr(err)
	}
	links := make([]*chatv1.TaskLink, 0, len(linkRows))
	for _, lr := range linkRows {
		accessible, title, snippet, rerr := s.resolveLink(ctx, s.st.DB(), p.UserID, lr)
		if rerr != nil {
			return nil, storageErr(rerr)
		}
		links = append(links, linkProto(lr, accessible, title, snippet))
	}
	attachments, err := s.loadTaskAttachments(ctx, s.st.DB(), task.ID)
	if err != nil {
		return nil, storageErr(err)
	}
	var commentCount int
	if err := s.st.DB().QueryRow(ctx, `SELECT count(*) FROM project_comments WHERE task_id = $1 AND deleted_at IS NULL`, task.ID).Scan(&commentCount); err != nil {
		return nil, storageErr(err)
	}
	detail := &chatv1.TaskDetail{
		Task:              task.proto(),
		Watching:          task.Watching,
		CallerPermissions: project.Perms,
		CommentCount:      uint32(commentCount),
		Checklist:         checklist,
		Links:             links,
		Attachments:       attachments,
	}
	for _, l := range labels {
		detail.Labels = append(detail.Labels, l.proto())
	}
	return connect.NewResponse(detail), nil
}

func linkProto(l linkRow, accessible bool, title, snippet string) *chatv1.TaskLink {
	out := &chatv1.TaskLink{
		Id:         l.ID,
		TaskId:     l.TaskID,
		Kind:       chatv1.TaskLinkKind(l.Kind),
		CreatedBy:  l.CreatedBy,
		CreatedAt:  timestamppb.New(l.CreatedAt),
		Accessible: accessible,
		Title:      title,
		Snippet:    snippet,
	}
	if l.RefID != nil {
		out.RefId = *l.RefID
	}
	if l.URL != nil {
		out.Url = *l.URL
	}
	return out
}

func (s *Service) ResolveTaskRefs(ctx context.Context, req *connect.Request[chatv1.ResolveTaskRefsRequest]) (*connect.Response[chatv1.ResolveTaskRefsResponse], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	ids := req.Msg.TaskIds
	if len(ids) == 0 || len(ids) > 20 {
		return nil, limitError(connect.CodeInvalidArgument, "invalid_task_refs", "task_ids must contain 1-20 distinct ids", 20)
	}
	seen := map[string]struct{}{}
	distinct := make([]string, 0, len(ids))
	for _, id := range ids {
		if id == "" {
			return nil, limitError(connect.CodeInvalidArgument, "invalid_task_refs", "invalid task id", 20)
		}
		if _, dup := seen[id]; dup {
			return nil, limitError(connect.CodeInvalidArgument, "invalid_task_refs", "duplicate task id", 20)
		}
		seen[id] = struct{}{}
		distinct = append(distinct, id)
	}
	out := &chatv1.ResolveTaskRefsResponse{}
	for _, id := range distinct {
		item := &chatv1.ResolveTaskRefItem{TaskId: id}
		project, task, err := s.loadTaskRead(ctx, s.st.DB(), p.UserID, id)
		if err == nil {
			s.withWatch(ctx, s.st.DB(), p.UserID, &task)
			_ = project
			item.Accessible = true
			item.Task = task.proto()
		} else {
			var cerr *connect.Error
			if errors.As(err, &cerr) && cerr.Code() == connect.CodeNotFound {
				item.Accessible = false
			} else if errors.As(err, &cerr) && cerr.Code() == connect.CodeInvalidArgument {
				item.Accessible = false
			} else {
				return nil, storageErr(err)
			}
		}
		out.Results = append(out.Results, item)
	}
	return connect.NewResponse(out), nil
}
