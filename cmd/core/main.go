// Command core runs the Fast Chat ConnectRPC core server.
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"connectrpc.com/connect"
	"golang.org/x/net/http2"
	"golang.org/x/net/http2/h2c"

	"example.com/chat/gen/go/chat/v1/chatv1connect"
	"example.com/chat/internal/attachments"
	"example.com/chat/internal/auth"
	"example.com/chat/internal/chat"
	"example.com/chat/internal/config"
	"example.com/chat/internal/docs"
	"example.com/chat/internal/forum"
	"example.com/chat/internal/httpx"
	"example.com/chat/internal/ratelimit"
	"example.com/chat/internal/realtime"
	"example.com/chat/internal/seed"
	"example.com/chat/internal/store"
	"example.com/chat/internal/workspace"
)

func main() {
	if err := run(); err != nil {
		slog.Error("core exited with error", "error", err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := config.Load()
	if err != nil {
		return fmt.Errorf("load config: %w", err)
	}
	logger := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	slog.SetDefault(logger)

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	openCtx, cancelOpen := context.WithTimeout(ctx, 30*time.Second)
	st, err := store.OpenWithMaxConns(openCtx, cfg.DatabaseURL, cfg.DatabaseMaxConns)
	cancelOpen()
	if err != nil {
		return err
	}
	defer st.Close()

	if cfg.AutoMigrate {
		// Large derived projections (e.g. the 0006 search index build over a
		// huge messages table) can take many minutes; give migrations their
		// own budget instead of the 30s startup timeout.
		migrateCtx, cancelMigrate := context.WithTimeout(ctx, 60*time.Minute)
		err := st.Migrate(migrateCtx)
		cancelMigrate()
		if err != nil {
			return fmt.Errorf("migrate database: %w", err)
		}
		logger.Info("migrations applied")
	}
	if cfg.AutoSeed {
		seedCtx, cancelSeed := context.WithTimeout(ctx, 30*time.Second)
		err := seed.Run(seedCtx, st)
		cancelSeed()
		if err != nil {
			return fmt.Errorf("seed database: %w", err)
		}
		logger.Info("seed data ensured", "demo_email", seed.DemoEmail)
	}

	pub := realtime.NewCentrifugoPublisher(cfg.CentrifugoAPIURL, cfg.CentrifugoAPIKey)

	authenticator := auth.NewAuthenticator(st)
	authSvc, err := auth.NewServiceConfigured(st, authenticator, pub, &cfg)
	if err != nil {
		return fmt.Errorf("init auth: %w", err)
	}
	roomSvc := chat.NewRoomService(st)
	workspaceSvc := workspace.NewService(st)
	messageSvc := chat.NewMessageService(st, pub)
	// NOTE: the three feature flows at the end of this file are intentionally
	// commented out (not deleted) while the repo is used for the learning
	// rewrite; the old implementation stays in git history (commit dfa6d8e).
	// REWRITE FLOW 2 (search): disabled in repo dev code; keep old code as reference.
	// searchSvc := search.NewService(st, messageSvc)
	// searchSvc.SetPMEnabled(cfg.PMEnabled)
	// // Warm the BM25 indexes into shared_buffers after startup so the first
	// // searches do not pay cold index reads.
	// go func() {
	// 	started := time.Now()
	// 	if err := st.PrewarmBM25(ctx); err != nil {
	// 		if ctx.Err() == nil {
	// 			logger.Warn("bm25 prewarm failed", "error", err)
	// 		}
	// 		return
	// 	}
	// 	logger.Info("bm25 indexes prewarmed", "duration_ms", time.Since(started).Milliseconds())
	// }()
	pushSvc := chat.NewPushService(st)
	forumSvc := forum.NewService(st, pub)
	docSvc := docs.NewService(st, pub)
	attachSvc, err := attachments.NewService(cfg, st)
	if err != nil {
		return fmt.Errorf("init attachments: %w", err)
	}
	bucketCtx, cancelBucket := context.WithTimeout(ctx, 5*time.Second)
	if err := attachSvc.EnsureBucket(bucketCtx); err != nil {
		logger.Warn("attachments bucket not ready; uploads will fail until S3 is reachable", "error", err)
	}
	cancelBucket()
	// REWRITE FLOW 3 (project management): disabled in repo dev code; keep old code as reference.
	// pmSvc := projects.NewService(st, projects.Options{
	// 	Publisher:       pub,
	// 	PresignDownload: attachSvc.PresignGet,
	// 	PMEnabled:       cfg.PMEnabled,
	// })
	// REWRITE FLOW 1 (realtime): disabled in repo dev code; keep old code as reference.
	// rtSvc := realtime.NewService(pub, func(ctx context.Context) (string, bool) {
	// 	p, ok := auth.PrincipalFromContext(ctx)
	// 	return p.UserID, ok
	// }, st, realtime.TokenConfig{
	// 	WSURL:         cfg.CentrifugoWSURL,
	// 	TokenSecret:   cfg.CentrifugoClientTokenHMACSecret,
	// 	TokenTTL:      cfg.CentrifugoTokenTTL,
	// 	PMEnabled:     cfg.PMEnabled,
	// 	ProjectAccess: pmSvc.FilterViewable,
	// })

	handlerOpts := []connect.HandlerOption{connect.WithInterceptors(
		authenticator.Interceptor(),
		ratelimit.UnaryInterceptor(ratelimit.New()),
	)}
	httpHandler := httpx.New(httpx.Options{
		CORSOrigins: cfg.CORSOrigins,
		Ready:       st.Ping,
		Register: func(mux *http.ServeMux) {
			authSvc.RegisterHTTP(mux)
			mux.Handle(chatv1connect.NewAuthServiceHandler(authSvc, handlerOpts...))
			mux.Handle(chatv1connect.NewSessionServiceHandler(authSvc, handlerOpts...))
			mux.Handle(chatv1connect.NewRoomServiceHandler(roomSvc, handlerOpts...))
			mux.Handle(chatv1connect.NewWorkspaceServiceHandler(workspaceSvc, handlerOpts...))
			mux.Handle(chatv1connect.NewMessageServiceHandler(messageSvc, handlerOpts...))
			// REWRITE FLOW 2 (search): uncomment after reimplementing.
			// mux.Handle(chatv1connect.NewSearchServiceHandler(searchSvc, handlerOpts...))
			mux.Handle(chatv1connect.NewForumServiceHandler(forumSvc, handlerOpts...))
			mux.Handle(chatv1connect.NewDocumentServiceHandler(docSvc, handlerOpts...))
			mux.Handle(chatv1connect.NewAttachmentServiceHandler(attachSvc, handlerOpts...))
			// REWRITE FLOW 1 (realtime): uncomment after reimplementing.
			// mux.Handle(chatv1connect.NewRealtimeServiceHandler(rtSvc, handlerOpts...))
			mux.Handle(chatv1connect.NewPushServiceHandler(pushSvc, handlerOpts...))
			// REWRITE FLOW 3 (project management): uncomment after reimplementing.
			// mux.Handle(chatv1connect.NewProjectServiceHandler(pmSvc, handlerOpts...))
		},
	})

	srv := &http.Server{
		Addr:              cfg.HTTPAddr,
		Handler:           h2c.NewHandler(httpHandler, &http2.Server{}),
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	errCh := make(chan error, 1)
	go func() {
		logger.Info("core listening", "addr", cfg.HTTPAddr, "env", cfg.Env)
		errCh <- srv.ListenAndServe()
	}()

	select {
	case <-ctx.Done():
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := srv.Shutdown(shutdownCtx); err != nil && !errors.Is(err, http.ErrServerClosed) {
			return fmt.Errorf("shutdown: %w", err)
		}
		return nil
	case err := <-errCh:
		if errors.Is(err, http.ErrServerClosed) {
			return nil
		}
		return err
	}
}
