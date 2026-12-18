package config

import (
	"testing"
	"time"
)

func TestLoadDefaults(t *testing.T) {
	cfg, err := load(func(string) string { return "" })
	if err != nil {
		t.Fatalf("load defaults: %v", err)
	}
	if cfg.HTTPAddr != DefaultHTTPAddr {
		t.Errorf("HTTPAddr = %q, want %q", cfg.HTTPAddr, DefaultHTTPAddr)
	}
	if cfg.DatabaseURL != DefaultDatabaseURL {
		t.Errorf("DatabaseURL = %q", cfg.DatabaseURL)
	}
	if !cfg.AutoMigrate || !cfg.AutoSeed {
		t.Errorf("AutoMigrate=%v AutoSeed=%v, want both true", cfg.AutoMigrate, cfg.AutoSeed)
	}
	if cfg.S3PublicEndpoint != DefaultS3Endpoint {
		t.Errorf("S3PublicEndpoint = %q, want fallback %q", cfg.S3PublicEndpoint, DefaultS3Endpoint)
	}
	if cfg.S3PresignTTL != 15*time.Minute {
		t.Errorf("S3PresignTTL = %v", cfg.S3PresignTTL)
	}
	if len(cfg.CORSOrigins) != 6 {
		t.Errorf("CORSOrigins = %v", cfg.CORSOrigins)
	}
	if cfg.CentrifugoWSURL != DefaultCentrifugoWSURL || cfg.CentrifugoTokenTTL != DefaultCentrifugoTokenTTL {
		t.Errorf("realtime defaults: ws=%q ttl=%v", cfg.CentrifugoWSURL, cfg.CentrifugoTokenTTL)
	}
	if cfg.CentrifugoClientTokenHMACSecret != DefaultCentrifugoClientTokenSecret {
		t.Errorf("realtime token secret = %q", cfg.CentrifugoClientTokenHMACSecret)
	}
}

func TestLoadOverrides(t *testing.T) {
	env := map[string]string{
		"APP_ENV":            "production",
		"HTTP_ADDR":          ":18080",
		"DATABASE_URL":       "postgresql://u:p@db:5432/x?sslmode=disable",
		"AUTO_MIGRATE":       "false",
		"AUTO_SEED":          "0",
		"S3_PRESIGN_TTL":     "5m",
		"S3_PUBLIC_ENDPOINT": "https://files.example.test/",
		"CORS_ORIGINS":       "https://app.example.test, https://admin.example.test ",
	}
	cfg, err := load(func(k string) string { return env[k] })
	if err != nil {
		t.Fatalf("load overrides: %v", err)
	}
	if cfg.Env != "production" || cfg.IsDevelopment() {
		t.Errorf("Env=%q IsDevelopment=%v", cfg.Env, cfg.IsDevelopment())
	}
	if cfg.AutoMigrate || cfg.AutoSeed {
		t.Errorf("AutoMigrate=%v AutoSeed=%v, want both false", cfg.AutoMigrate, cfg.AutoSeed)
	}
	if cfg.S3PublicEndpoint != "https://files.example.test" {
		t.Errorf("S3PublicEndpoint = %q", cfg.S3PublicEndpoint)
	}
	if len(cfg.CORSOrigins) != 2 || cfg.CORSOrigins[0] != "https://app.example.test" {
		t.Errorf("CORSOrigins = %v", cfg.CORSOrigins)
	}
}

func TestLoadRejectsBadValues(t *testing.T) {
	cases := map[string]map[string]string{
		"bad db scheme": {"DATABASE_URL": "mysql://u:p@db/x"},
		"bad bool":      {"AUTO_SEED": "maybe"},
		"bad duration":  {"S3_PRESIGN_TTL": "forever"},
		"zero ttl":      {"S3_PRESIGN_TTL": "0s"},
		"bad url":       {"S3_ENDPOINT": "/relative"},
	}
	for name, env := range cases {
		t.Run(name, func(t *testing.T) {
			if _, err := load(func(k string) string { return env[k] }); err == nil {
				t.Fatal("expected error, got nil")
			}
		})
	}
}
