/* Real-backend bridge facade: re-exports the public timeline mapping helpers,
 * hydration entry points, and bridge attachment from ./remote-bridge modules. */
export type { ChatRemoteBridge } from "./remote-bridge/types";
export { toChatMessage, toChatWorkspace } from "./remote-bridge/mapping";
export {
  hydrateChatFromRemote,
  hydrateWorkspaceRooms,
} from "./remote-bridge/hydrate";
export { attachRemoteBridge } from "./remote-bridge/attach";
