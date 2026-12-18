// Package migrations embeds SQL schema migrations for the core database.
package migrations

import "embed"

// FS holds ordered migration files named NNNN_description.sql.
//
//go:embed *.sql
var FS embed.FS
