/* Mock backend + transport + preferences bridge. */
export * from "./mock-backend.ts";
export * from "./preferences-transport.ts";
export * from "./chat-sink.ts";
export { createRemoteChatApi, putUpload, mapConnectError } from "./remote.ts";
export {
  AUTH_TOKEN_STORAGE_KEY,
  getAuthToken,
  isRemoteMode,
  resolveChatApiMode,
  resolveChatApiUrl,
  setAuthToken,
  type ChatApiMode,
} from "./remote-config.ts";
