/* Session management and user preference contracts. */

import type { AppearancePreferences } from "../../appearance/preferences";
import type { AuthMethod, EmptyResponse } from "./common";

export interface SessionInfo {
  id: string;
  deviceId: string;
  deviceName?: string;
  userAgent?: string;
  authMethod: AuthMethod;
  mfaVerified: boolean;
  createdAt: string;
  lastUsedAt?: string;
  expiresAt: string;
  current: boolean;
}

export type GetMeRequest = EmptyResponse;

export type RefreshSessionRequest = EmptyResponse;

export interface RefreshSessionResponse {
  token: string;
  expiresAt: string;
}

export type LogoutRequest = EmptyResponse;

export type LogoutResponse = EmptyResponse;

export type LogoutAllRequest = EmptyResponse;

export type LogoutAllResponse = EmptyResponse;

export type ListSessionsRequest = EmptyResponse;

export interface ListSessionsResponse {
  sessions: SessionInfo[];
}

export interface RevokeSessionRequest {
  sessionId: string;
}

export type RevokeSessionResponse = EmptyResponse;

export interface UserPreferences {
  appearance: AppearancePreferences;
  version: number;
  updatedAt?: string;
}

export type GetPreferencesRequest = EmptyResponse;

export interface UpdatePreferencesRequest {
  appearance: AppearancePreferences;
  expectedVersion: number;
  clientRequestId: string;
}
