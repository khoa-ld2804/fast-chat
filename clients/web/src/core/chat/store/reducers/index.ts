/* Root chat-store reducer: dispatches each event to the reducer slice that
 * owns its event family. Unclaimed event types leave the context unchanged. */
import type { ChatContext } from "../../context";
import type { ChatEvent } from "../../events";
import type { ChatPorts } from "../../ports";
import { reduceConversationEvents } from "./conversation";
import { reduceMessageLifecycleEvents } from "./message-lifecycle";
import { reduceRemoteMessageEvents } from "./remote-messages";
import { reduceRemoteRoomEvents } from "./remote-rooms";
import { reduceRoomWorkspaceEvents } from "./rooms-workspace";
import { reduceSearchChromeEvents } from "./search-chrome";

export function reduce(
  ctx: ChatContext,
  event: ChatEvent,
  ports: ChatPorts,
): ChatContext {
  const remoteRooms = reduceRemoteRoomEvents(ctx, event);
  if (remoteRooms !== ctx) return remoteRooms;
  const remoteMessages = reduceRemoteMessageEvents(ctx, event);
  if (remoteMessages !== ctx) return remoteMessages;
  const conversation = reduceConversationEvents(ctx, event, ports);
  if (conversation !== ctx) return conversation;
  const lifecycle = reduceMessageLifecycleEvents(ctx, event);
  if (lifecycle !== ctx) return lifecycle;
  const roomsWorkspace = reduceRoomWorkspaceEvents(ctx, event);
  if (roomsWorkspace !== ctx) return roomsWorkspace;
  const searchChrome = reduceSearchChromeEvents(ctx, event);
  if (searchChrome !== ctx) return searchChrome;
  return ctx;
}
