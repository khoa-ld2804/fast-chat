#!/usr/bin/env bash
# Allocation regression gate for every desktop + mobile Rune scene.
#
# Measures warm per-frame alloc/realloc/dealloc calls, bytes, view-only
# allocations, boot allocation and teardown frees using the test counting
# allocator, and enforces the ceilings in tests/alloc_probe.rs.
#
# Usage:
#   scripts/alloc-budget.sh                 # 24 measured frames/scene
#   FASTCHAT_ALLOC_ITERS=6 scripts/alloc-budget.sh
#   FASTCHAT_ALLOC_TRACE=1 scripts/alloc-budget.sh   # print full report
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
FASTCHAT_ALLOC_TRACE="${FASTCHAT_ALLOC_TRACE:-1}" \
FASTCHAT_ALLOC_BUDGET=1 \
FASTCHAT_ALLOC_ITERS="${FASTCHAT_ALLOC_ITERS:-24}" \
  cargo test -p chat-rune --test alloc_probe --offline -- --nocapture
