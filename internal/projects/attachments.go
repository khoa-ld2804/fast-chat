package projects

import (
	"context"
	"errors"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"
	"google.golang.org/protobuf/types/known/timestamppb"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/httpx"
)

func (s *Service) attachmentByID(ctx context.Context, tx pgx.Tx, attachmentID string) (filename, contentType, objectKey string, size int64, status int16, createdAt time.Time, err error) {
	err = tx.QueryRow(ctx, `
		SELECT filename, content_type, object_key, size, status, created_at
		FROM attachments WHERE id = $1`, attachmentID).
		Scan(&filename, &contentType, &objectKey, &size, &status, &createdAt)
	return
}

func (s *Service) BindTaskAttachment(ctx context.Context, req *connect.Request[chatv1.BindTaskAttachmentRequest]) (*connect.Response[chatv1.TaskAttachment], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	resp, eff, err := runIdempotent(ctx, s, p.UserID, "BindTaskAttachment", m.ClientRequestId, m, func(tx pgx.Tx, eff *effects) (*chatv1.TaskAttachment, error) {
		project, task, err := s.loadTaskAccess(ctx, tx, p.UserID, m.TaskId, true, false)
		if err != nil {
			return nil, err
		}
		if err := requirePerm(project, permEdit); err != nil {
			return nil, err
		}
		if err := requireActive(project); err != nil {
			return nil, err
		}
		if m.AttachmentId == "" {
			return nil, notFound("attachment_not_found")
		}
		var (
			uploader   string
			room       *string
			purposeVal int16
			attStatus  int16
		)
		err = tx.QueryRow(ctx, `
			SELECT uploader_id, room_id, purpose, status FROM attachments WHERE id = $1`, m.AttachmentId).
			Scan(&uploader, &room, &purposeVal, &attStatus)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, notFound("attachment_not_found")
		}
		if err != nil {
			return nil, storageErr(err)
		}
		if uploader != p.UserID || attStatus == 3 {
			return nil, notFound("attachment_not_found")
		}
		if attStatus != 2 {
			return nil, httpx.Error(connect.CodeFailedPrecondition, "attachment_not_ready", "attachment is not ready")
		}
		if purposeVal != 5 || room != nil {
			return nil, invalidArg("invalid_attachment_binding", "attachment must be a task attachment")
		}
		var boundTask string
		err = tx.QueryRow(ctx, `SELECT task_id FROM project_task_attachments WHERE attachment_id = $1`, m.AttachmentId).Scan(&boundTask)
		if err == nil {
			if boundTask != task.ID {
				return nil, httpx.Error(connect.CodeAlreadyExists, "attachment_already_bound", "attachment is bound to another task")
			}
			// Already bound to this task: return the existing binding.
			var addedBy string
			var createdAt time.Time
			if err := tx.QueryRow(ctx, `
				SELECT COALESCE(added_by, ''), created_at FROM project_task_attachments
				WHERE task_id = $1 AND attachment_id = $2`, task.ID, m.AttachmentId).Scan(&addedBy, &createdAt); err != nil {
				return nil, storageErr(err)
			}
			filename, contentType, objectKey, size, st, catt, err := s.attachmentByID(ctx, tx, m.AttachmentId)
			if err != nil {
				return nil, storageErr(err)
			}
			att := &chatv1.Attachment{
				Id: m.AttachmentId, Filename: filename, ContentType: contentType, Size: uint64(size),
				Status: chatv1.AttachmentStatus(st), CreatedAt: timestamppb.New(catt),
			}
			if st == 2 && s.presign != nil {
				att.DownloadUrl = s.presign(ctx, objectKey)
			}
			return &chatv1.TaskAttachment{TaskId: task.ID, Attachment: att, AddedBy: addedBy, CreatedAt: timestamppb.New(createdAt), TaskVersion: task.Version}, nil
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return nil, storageErr(err)
		}
		var count int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM project_task_attachments WHERE task_id = $1`, task.ID).Scan(&count); err != nil {
			return nil, storageErr(err)
		}
		if count >= 20 {
			return nil, httpx.Error(connect.CodeResourceExhausted, "attachment_limit_reached", "attachment limit reached")
		}
		now := s.now()
		if _, err := tx.Exec(ctx, `
			INSERT INTO project_task_attachments (task_id, attachment_id, added_by, created_at)
			VALUES ($1, $2, $3, $4)`, task.ID, m.AttachmentId, p.UserID, now); err != nil {
			if isUniqueViolation(err) {
				return nil, httpx.Error(connect.CodeAlreadyExists, "attachment_already_bound", "attachment is bound to another task")
			}
			return nil, storageErr(err)
		}
		updated, err := s.touchTaskEvent(ctx, tx, eff, p.UserID, project.ID, task.ID, "updated", now)
		if err != nil {
			return nil, storageErr(err)
		}
		filename, contentType, objectKey, size, st, catt, err := s.attachmentByID(ctx, tx, m.AttachmentId)
		if err != nil {
			return nil, storageErr(err)
		}
		att := &chatv1.Attachment{
			Id: m.AttachmentId, Filename: filename, ContentType: contentType, Size: uint64(size),
			Status: chatv1.AttachmentStatus(st), CreatedAt: timestamppb.New(catt),
		}
		if st == 2 && s.presign != nil {
			att.DownloadUrl = s.presign(ctx, objectKey)
		}
		return &chatv1.TaskAttachment{TaskId: task.ID, Attachment: att, AddedBy: p.UserID, CreatedAt: timestamppb.New(now), TaskVersion: updated.Version}, nil
	})
	if err != nil {
		return nil, err
	}
	s.dispatch(ctx, eff)
	return connect.NewResponse(resp), nil
}

func (s *Service) UnbindTaskAttachment(ctx context.Context, req *connect.Request[chatv1.UnbindTaskAttachmentRequest]) (*connect.Response[chatv1.UnbindTaskAttachmentResponse], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	resp, eff, err := runIdempotent(ctx, s, p.UserID, "UnbindTaskAttachment", m.ClientRequestId, m, func(tx pgx.Tx, eff *effects) (*chatv1.UnbindTaskAttachmentResponse, error) {
		project, task, err := s.loadTaskAccess(ctx, tx, p.UserID, m.TaskId, true, false)
		if err != nil {
			return nil, err
		}
		if err := requirePerm(project, permEdit); err != nil {
			return nil, err
		}
		if err := requireActive(project); err != nil {
			return nil, err
		}
		tag, err := tx.Exec(ctx, `
			DELETE FROM project_task_attachments WHERE task_id = $1 AND attachment_id = $2`, task.ID, m.AttachmentId)
		if err != nil {
			return nil, storageErr(err)
		}
		if tag.RowsAffected() == 0 {
			return nil, notFound("attachment_not_found")
		}
		now := s.now()
		updated, err := s.touchTaskEvent(ctx, tx, eff, p.UserID, project.ID, task.ID, "updated", now)
		if err != nil {
			return nil, storageErr(err)
		}
		return &chatv1.UnbindTaskAttachmentResponse{TaskVersion: updated.Version}, nil
	})
	if err != nil {
		return nil, err
	}
	s.dispatch(ctx, eff)
	return connect.NewResponse(resp), nil
}
