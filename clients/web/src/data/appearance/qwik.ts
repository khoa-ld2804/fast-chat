/* Single browser/data surface for appearance: pure defaults + persistence,
 * reactive theme/design controllers.
 */
export * from "~/core/appearance/design";
export * from "~/core/appearance/theme";
export { SEND_STRATEGIES, createSendStrategy } from "~/core/appearance/send-strategy";
export type { SendKeyInput, SendStrategy } from "~/core/appearance/send-strategy";

export * from "./design";
export * from "./theme";
