/* Document Markdown link policy: classifies targets as secure, insecure, or blocked. */
import type { MarkdownLinkClassification } from "./markdown-types.ts";

/**
 * Classifies a link target against the §2.1 policy:
 * https is secure, http is allowed but visibly insecure, embedded credentials
 * and every other scheme (javascript/data/vbscript/file/mailto/relative) are
 * rejected before any anchor is created.
 */
export function classifyLink(raw: string): MarkdownLinkClassification {
  let candidate = raw.trim();
  if (!candidate) return { kind: "blocked", reason: "empty" };
  if (candidate.startsWith("<") && candidate.endsWith(">")) {
    candidate = candidate.slice(1, -1).trim();
  }
  if (!candidate) return { kind: "blocked", reason: "empty" };
  // Whitespace or control characters inside a URL are never linkified.
  for (let i = 0; i < candidate.length; i++) {
    const code = candidate.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f) {
      return { kind: "blocked", reason: "whitespace" };
    }
  }
  if (candidate.startsWith("//")) {
    return { kind: "blocked", reason: "protocol_relative" };
  }
  if (/^www\./i.test(candidate)) {
    candidate = `https://${candidate}`;
  }
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(candidate);
  if (!scheme) {
    return { kind: "blocked", reason: "relative" };
  }
  const protocol = scheme[1].toLowerCase();
  if (protocol !== "https" && protocol !== "http") {
    return { kind: "blocked", reason: "unsupported_scheme" };
  }
  // Reject embedded credentials even before URL parsing normalizes them.
  const afterScheme = candidate.slice(scheme[0].length);
  const authority = afterScheme.split(/[/?#]/, 1)[0] ?? "";
  if (authority.includes("@")) {
    return { kind: "blocked", reason: "embedded_credentials" };
  }
  try {
    const url = new URL(candidate);
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      return { kind: "blocked", reason: "unsupported_scheme" };
    }
    if (url.username || url.password || !url.hostname) {
      return { kind: "blocked", reason: "invalid_authority" };
    }
    if (url.protocol === "https:") {
      url.protocol = "https:";
      return { kind: "link", href: url.href, safety: "secure" };
    }
    // Keep the http scheme visible as typed (avoids upgrading semantics).
    const href = `http://${url.host}${url.pathname}${url.search}${url.hash}`;
    return { kind: "link", href, safety: "insecure" };
  } catch {
    return { kind: "blocked", reason: "invalid_url" };
  }
}
