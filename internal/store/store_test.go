package store

import (
	"context"
	"os"
	"testing"
	"time"

	"example.com/chat/migrations"
)

// TestMigrateIntegration runs against a disposable Postgres database when
// CHAT_TEST_DATABASE_URL is set (real Postgres + ParadeDB in CI/dev).
func TestMigrateIntegration(t *testing.T) {
	url := os.Getenv("CHAT_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("CHAT_TEST_DATABASE_URL not set")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	st, err := Open(ctx, url)
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	defer st.Close()
	if err := st.Migrate(ctx); err != nil {
		t.Fatalf("first migrate: %v", err)
	}
	if err := st.Migrate(ctx); err != nil {
		t.Fatalf("second migrate should be a no-op: %v", err)
	}
	entries, err := migrations.FS.ReadDir(".")
	if err != nil || len(entries) == 0 {
		t.Fatalf("embedded migrations: %v, %d entries", err, len(entries))
	}
	var applied int
	if err := st.DB().QueryRow(ctx, `SELECT count(*) FROM schema_migrations`).Scan(&applied); err != nil {
		t.Fatalf("count migrations: %v", err)
	}
	if applied < len(entries)-1 { // embed.go is not a .sql migration
		t.Fatalf("applied %d migrations, want >= %d", applied, len(entries)-1)
	}
}
