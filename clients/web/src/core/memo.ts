/* Tiny pure shallow memoizer (single-entry) shared by derived-view selectors. */

/**
 * Memoize a pure function by its last arguments, compared shallowly with
 * `Object.is`. Keeps only the most recent call, so alternating inputs simply
 * recompute. No input or result is mutated.
 */
export function memoize<TArgs extends readonly unknown[], TResult>(
  fn: (...args: TArgs) => TResult,
): (...args: TArgs) => TResult {
  let hasCache = false;
  let lastArgs: TArgs | null = null;
  let lastResult = undefined as TResult;

  return (...args: TArgs): TResult => {
    if (
      hasCache &&
      lastArgs !== null &&
      lastArgs.length === args.length &&
      lastArgs.every((value, index) => Object.is(value, args[index]))
    ) {
      return lastResult;
    }
    lastArgs = args;
    lastResult = fn(...args);
    hasCache = true;
    return lastResult;
  };
}
