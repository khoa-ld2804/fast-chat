/* Framework-agnostic chat store facade: re-exports the public contracts and
 * store factory from the cohesive modules in ./store. */
export { createChatStore } from "./store/create-store";
export type {
  ChatActions,
  ChatStore,
  ChatStoreOptions,
  CreateRoomInput,
} from "./store/types";
