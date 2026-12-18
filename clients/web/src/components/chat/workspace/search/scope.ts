import type { QRL } from "@qwik.dev/core";
import type { GlobalSearchScope } from "~/core/search";
import type { SearchScope } from "../../primitives";

/**
 * Accepts both the legacy chat scope callback and the richer global scope
 * callback so WorkspaceView's existing QRL stays assignable; callers use
 * `emitScopeChange` to invoke either shape with a global scope.
 */
export type ScopeChangeHandler =
  | QRL<(scope: GlobalSearchScope) => void>
  | QRL<(scope: SearchScope) => void>;

export function emitScopeChange(
  handler: ScopeChangeHandler | undefined,
  scope: GlobalSearchScope,
): void {
  (handler as QRL<(scope: GlobalSearchScope) => void> | undefined)?.(scope);
}
