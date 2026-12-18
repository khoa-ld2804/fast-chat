/* Serializable options shared by the forum seed and Qwik controller. */

export interface ForumRoomOptions {
  viewerId?: string;
  viewerName?: string;
  canModerate?: boolean;
}
