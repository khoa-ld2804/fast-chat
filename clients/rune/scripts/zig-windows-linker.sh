#!/usr/bin/env bash
# GCC-style linker driver for `x86_64-pc-windows-gnu` cross builds on Linux/macOS.
#
# Wraps Zig's bundled clang + MinGW-w64 headers/CRT + lld-link so Rust GNU-target
# links work without `x86_64-w64-mingw32-gcc`/`windres` installed:
# - supplies empty archives for libs rustc asks for but Zig models inside zigc.lib
# - supplies a minimal libgcc_eh unwind shim (release uses panic=abort)
# - drops rustc's empty `list.def` (Zig's driver rejects positional .def files)
# - embeds the Windows manifest + app icon into chat-rune executables via `zig rc`
#
# Used by `.cargo/config.toml` (`target.x86_64-pc-windows-gnu.linker`).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

find_zig() {
  if [ -n "${ZIG:-}" ] && [ -x "$ZIG" ]; then printf '%s\n' "$ZIG"; return; fi
  if command -v zig >/dev/null 2>&1; then command -v zig; return; fi
  if [ -x "$HOME/.local/bin/zig" ]; then printf '%s\n' "$HOME/.local/bin/zig"; return; fi
  echo "zig-windows-linker: zig not found (set ZIG=/path/to/zig)" >&2
  exit 1
}
ZIG_BIN="$(find_zig)"
CACHE="${FASTCHAT_WIN_CACHE:-$ROOT/target/.zig-windows-gnu}"
STUBS="$CACHE/stubs"
mkdir -p "$STUBS"

# Empty archives for libraries rustc/std names explicitly; Zig links the real
# libc/CRT from its own zigc.lib/libmingw32.lib instead.
for lib in msvcrt mingwex mingw32 gcc pthread ucrt; do
  if [ ! -f "$STUBS/lib$lib.a" ]; then
    (cd "$STUBS" && ar rcs "lib$lib.a.tmp" && mv "lib$lib.a.tmp" "lib$lib.a")
  fi
done

# Minimal link shim for the GCC unwinder symbols Rust std references even with
# panic=abort. Not a real unwinder; any call aborts. Rust code here does not
# unwind, and no C++ exceptions cross Rust frames.
if [ ! -f "$STUBS/libgcc_eh.a" ]; then
  cat > "$STUBS/unwind_stubs.c" <<'EOF'
#include <stdlib.h>
__attribute__((noreturn)) static void fail(void) { abort(); }
void _Unwind_Resume(void *e) { (void)e; fail(); }
void _Unwind_DeleteException(void *e) { (void)e; }
int _Unwind_RaiseException(void *e) { (void)e; return 1; }
int _Unwind_ForcedUnwind(void *e, void *stop, void *arg) { (void)e; (void)stop; (void)arg; return 1; }
int _Unwind_Backtrace(void *trace, void *arg) { (void)trace; (void)arg; return 1; }
unsigned long _Unwind_GetGR(void *c, int i) { (void)c; (void)i; return 0; }
void _Unwind_SetGR(void *c, int i, unsigned long v) { (void)c; (void)i; (void)v; }
unsigned long _Unwind_GetIP(void *c) { (void)c; return 0; }
unsigned long _Unwind_GetIPInfo(void *c, int *ip) { (void)c; *ip = 0; return 0; }
void _Unwind_SetIP(void *c, unsigned long v) { (void)c; (void)v; }
unsigned long _Unwind_GetLanguageSpecificData(void *c) { (void)c; return 0; }
unsigned long _Unwind_GetRegionStart(void *c) { (void)c; return 0; }
unsigned long _Unwind_GetDataRelBase(void *c) { (void)c; return 0; }
unsigned long _Unwind_GetTextRelBase(void *c) { (void)c; return 0; }
unsigned long _Unwind_GetCFA(void *c) { (void)c; return 0; }
unsigned long _Unwind_FindEnclosingFunction(void *p) { (void)p; return 0; }
int _Unwind_IsSignalFrame(void *c) { (void)c; return 0; }
void _Unwind_SetSignalFrame(void *c, int v) { (void)c; (void)v; }
void *_Unwind_GetPersonalityData(void *c) { (void)c; return 0; }
void _Unwind_SetPersonalityData(void *c, void *v) { (void)c; (void)v; }
void *_Unwind_GetPersonalityDataRel(void *c) { (void)c; return 0; }
void *_Unwind_Find_FDE(void *pc, void *bases) { (void)pc; (void)bases; return 0; }
int _GCC_specific_handler(void *a, void *b, void *c, void *d, void *e, void *f) {
  (void)a; (void)b; (void)c; (void)d; (void)e; (void)f; return 0;
}
EOF
  TMP_OBJ="$STUBS/unwind_stubs.$$.o"
  "$ZIG_BIN" cc -target x86_64-windows-gnu -c "$STUBS/unwind_stubs.c" -o "$TMP_OBJ"
  TMP_A="$STUBS/libgcc_eh.$$.a"
  ar rcs "$TMP_A" "$TMP_OBJ"
  mv "$TMP_A" "$STUBS/libgcc_eh.a"
  rm -f "$TMP_OBJ"
fi

# Manifest + icon resource (equivalent of the MSVC build.rs manifest embed).
RES="$CACHE/app.res"
if [ ! -f "$RES" ]; then
  RC="$CACHE/app.rc"
  {
    printf '1 24 "%s"\n' "$ROOT/desktop/windows/fastchat.exe.manifest"
    printf '1 ICON "%s"\n' "$ROOT/assets/icons/fastchat.ico"
  } > "$RC"
  "$ZIG_BIN" rc /fo "$RES.$$" "$RC"
  mv "$RES.$$" "$RES"
fi

is_dll=0
out=""
prev=""
for a in "$@"; do
  case "$a" in
    -Wl,--out-implib=*) is_dll=1 ;;
  esac
  if [ "$prev" = "-o" ]; then out="$a"; fi
  prev="$a"
done

args=()
for a in "$@"; do
  case "$a" in
    # Zig's driver already supplies its CRT/libc and treats -nodefaultlibs as
    # dropping them, leaving unresolved libc symbols.
    -nodefaultlibs|-lmsvcrt|-lmingwex|-lmingw32|-lgcc|-l:libpthread.a|-Wl,-Bstatic|-Wl,-Bdynamic) continue ;;
    # rustc emits an empty EXPORTS .def for raw-dylib/cdylib; Zig's in-process
    # lld-link does not accept positional .def files.
    -Wl,*.def) continue ;;
  esac
  args+=("$a")
done

case "${out##*/}" in
  chat-rune.exe|chat_rune-*.exe)
    [ "$is_dll" = 0 ] && args+=("$RES")
    ;;
esac

exec "$ZIG_BIN" cc -target x86_64-windows-gnu -L"$STUBS" "${args[@]}"
