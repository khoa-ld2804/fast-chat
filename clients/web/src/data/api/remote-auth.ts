/* Facade for the remote auth adapter (ConnectRPC). Mirrors the mock
 * AuthController contract but returns Promises; UI handlers already run inside
 * async QRLs and await `authActions()` results. Token persistence shares the
 * `chat.auth.token.v1` key with the remote API transport. Implementation lives
 * in `./remote-auth/*`. */
export type { RemoteAuthBackend } from "./remote-auth/backend-types.ts";
export { createRemoteAuthBackend } from "./remote-auth/backend.ts";
export type { RemoteAuthController } from "./remote-auth/controller-types.ts";
export { createRemoteAuthController } from "./remote-auth/controller.ts";
