/* Framework-agnostic realtime sync engine implementation.
 * Owned by core/realtime; owns subscription intent, ordered apply (contiguous
 * roomSeq / monotonic revision), gap detection, reconnect/foreground catch-up,
 * ephemeral typing/presence state, own-typing suppression, a bounded event log,
 * and deterministic cleanup. Pure TS, no DOM/Qwik. */

import { normalizeRoomIds, roomChannel } from "./channels.ts";
import {
  eventRevision,
  eventSeq,
  isValidPublication,
  type RealtimeEvent,
  type RealtimePublication,
} from "./events.ts";
import {
  advanceCursor,
  isDurablePublication,
  selectRecoverablePublications,
} from "./protocol.ts";
import type { RealtimeLogEntry } from "./client-types.ts";
import { RealtimeClientBase } from "./client-base.ts";
import {
  clearChannelSelfEchoes,
  pruneChannelSelfEchoes,
  selfEchoKey,
} from "./client-echo.ts";
import {
  expireTypingUsers,
  recordTypingUser,
  removeTypingUser,
  soonestTypingExpiry,
} from "./client-typing.ts";

type ApplyOutcome = "applied" | "duplicate" | "gap" | "ignored" | "echo";

export class RealtimeClient extends RealtimeClientBase {
  /** Replace the desired room subscription set (1..200 distinct rooms). */
  setRooms(rooms: readonly string[]): void {
    if (this.closed) throw new Error("Realtime client is closed");
    const next = normalizeRoomIds(rooms, { allowEmpty: true });
    const same =
      next.length === this.desiredRooms.length &&
      next.every((roomId, index) => roomId === this.desiredRooms[index]);
    if (same) return;
    this.desiredRooms = next;
    if (!this.transportConnected) {
      this.emit();
      return;
    }
    const previous = this.activeChannels;
    const desired = this.desiredChannels();
    const nextActive = new Set(desired);
    const added = desired.filter((channel) => !previous.has(channel));
    for (const channel of previous) {
      if (nextActive.has(channel)) continue;
      this.clearRoomEphemeral(channel);
      this.pendingRecoveries.delete(channel);
      this.clearSelfEchoes(channel);
    }
    this.activeChannels = nextActive;
    this.transport.setChannels(desired);
    this.emit();
    if (added.length > 0) {
      void this.recoverChannels(added, this.connectionGeneration);
    }
  }

  /** Trigger catch-up (reconnect, foreground, periodic visible-room sync). */
  async recoverNow(channel?: string): Promise<number> {
    if (this.closed || !this.transportConnected) return 0;
    if (channel !== undefined) {
      if (!this.activeChannels.has(channel)) return 0;
      return this.recoverChannel(channel, this.connectionGeneration);
    }
    const total = await this.recoverChannels(
      [...this.activeChannels],
      this.connectionGeneration,
    );
    return total;
  }

  /* ---------------- connection state ---------------- */

  private desiredChannels(): string[] {
    return [this.userCh, ...this.desiredRooms.map(roomChannel)];
  }

  protected handleConnected(): void {
    if (this.closed) return;
    const generation = ++this.connectionGeneration;
    const wasReconnect = this.everConnected;
    if (wasReconnect) this.reconnectCount += 1;
    this.transportConnected = true;
    this.status = wasReconnect ? "reconnecting" : "connecting";
    const desired = this.desiredChannels();
    this.activeChannels = new Set(desired);
    try {
      this.transport.setChannels(desired);
    } catch {
      // A transport rejection leaves subscriptions empty; catch-up below is a no-op.
      this.activeChannels.clear();
    }
    this.emit();
    void this.finishConnect(generation);
  }

  private async finishConnect(generation: number): Promise<void> {
    if (this.activeChannels.size > 0) {
      await this.recoverChannels([...this.activeChannels], generation);
    }
    if (
      this.closed ||
      !this.transportConnected ||
      generation !== this.connectionGeneration
    ) {
      return;
    }
    this.everConnected = true;
    this.status = "connected";
    this.emit();
  }

  protected handleDisconnected(): void {
    if (this.closed) return;
    this.connectionGeneration += 1;
    this.transportConnected = false;
    this.activeChannels.clear();
    this.pendingRecoveries.clear();
    this.status = "offline";
    this.emit();
  }

  /* ---------------- catch-up ---------------- */

  private async recoverChannels(
    channels: readonly string[],
    generation: number,
  ): Promise<number> {
    const results = await Promise.all(
      channels.map((channel) => this.recoverChannel(channel, generation)),
    );
    return results.reduce((sum, count) => sum + count, 0);
  }

  private async recoverChannel(
    channel: string,
    generation: number,
  ): Promise<number> {
    const fetchHistory = this.transport.fetchHistory;
    if (!fetchHistory) return 0;
    if (!this.canRecover(channel, generation)) return 0;
    if (this.pendingRecoveries.has(channel)) return 0;
    this.pendingRecoveries.add(channel);
    try {
      const cursor = this.cursors.get(channel);
      const raw = await fetchHistory.call(
        this.transport,
        channel,
        cursor ? { ...cursor } : undefined,
      );
      if (!this.canRecover(channel, generation)) return 0;
      const publications = selectRecoverablePublications(
        Array.isArray(raw) ? raw : [],
        channel,
        cursor,
      );
      let applied = 0;
      let blocked = false;
      for (const publication of publications) {
        if (this.closed) return applied;
        const outcome = this.applyPublication(
          publication.data,
          channel,
          publication,
          "catchUp",
          false,
        );
        if (outcome === "applied" || outcome === "echo") {
          applied += 1;
          this.catchUpCount += 1;
        } else if (outcome === "gap") {
          blocked = true;
          break;
        }
      }
      if (!blocked && this.cursorReachedMaxSeen(channel))
        this.gaps.delete(channel);
      if (applied > 0) this.emit();
      return applied;
    } catch {
      // Catch-up is best-effort; live delivery and future recoveries retry.
      return 0;
    } finally {
      this.pendingRecoveries.delete(channel);
    }
  }

  private canRecover(channel: string, generation: number): boolean {
    return (
      !this.closed &&
      this.transportConnected &&
      generation === this.connectionGeneration &&
      this.activeChannels.has(channel)
    );
  }

  /* ---------------- apply pipeline ---------------- */

  protected receiveLive(publication: RealtimePublication): void {
    if (this.closed || !this.transportConnected) return;
    if (!isValidPublication(publication)) return;
    const channel = publication.channel;
    if (!this.activeChannels.has(channel)) return;
    const outcome = this.applyPublication(
      publication.data,
      channel,
      publication,
      "live",
      true,
    );
    if (outcome === "gap") {
      this.scheduleRecovery(channel);
      this.emit();
    } else if (outcome === "applied") {
      this.emit();
    }
  }

  /** Own durable publication accepted: advance ordering cursor, never render. */
  protected acknowledgeSelf(publication: RealtimePublication): void {
    if (this.closed || !this.transportConnected) return;
    if (!isValidPublication(publication)) return;
    const channel = publication.channel;
    if (!this.activeChannels.has(channel)) return;
    if (publication.seq === undefined) return;
    const cursor = this.cursors.get(channel);
    if (cursor?.seq !== undefined && publication.seq <= cursor.seq) return;
    this.selfEchoes.add(`${channel}#${publication.seq}`);
    const outcome = this.applyPublication(
      publication.data,
      channel,
      publication,
      "live",
      false,
    );
    if (outcome === "echo") {
      this.emit();
    } else if (outcome === "gap") {
      this.scheduleRecovery(channel);
      this.emit();
    }
  }

  private scheduleRecovery(channel: string): void {
    const generation = this.connectionGeneration;
    queueMicrotask(() => {
      if (!this.canRecover(channel, generation)) return;
      void this.recoverChannel(channel, generation);
    });
  }

  private applyPublication(
    raw: RealtimeEvent,
    channel: string,
    publication: RealtimePublication,
    mode: "live" | "catchUp",
    emit: boolean,
  ): ApplyOutcome {
    const event = raw;
    // Own typing never renders for the sender, on any tab.
    if (event.kind === "typing.updated" && event.userId === this.userId) {
      return "ignored";
    }
    const seq = eventSeq(event);
    const revision = eventRevision(event);
    const cursor = this.cursors.get(channel);
    const hasHistorySource = typeof this.transport.fetchHistory === "function";
    const echoKey = selfEchoKey(channel, seq);
    const isSelfEcho = echoKey !== null && this.selfEchoes.has(echoKey);

    if (isDurablePublication(publication)) {
      if (seq !== undefined) {
        const maxSeen = this.maxSeenSeq.get(channel) ?? 0;
        if (seq > maxSeen) this.maxSeenSeq.set(channel, seq);
      }
      if (seq !== undefined) {
        const last = cursor?.seq;
        if (last !== undefined && seq <= last) return "duplicate";
        if (last !== undefined && seq > last + 1) {
          this.gaps.set(channel, (this.gaps.get(channel) ?? 0) + 1);
          return "gap";
        }
        if (last === undefined && mode === "live" && seq > 1) {
          if (hasHistorySource) return "gap";
          // No history source: accept the first published seq as baseline.
        }
      }
      if (revision !== undefined && cursor?.revision !== undefined) {
        if (revision <= cursor.revision) return "duplicate";
      }
    } else if (revision !== undefined && cursor?.revision !== undefined) {
      if (revision <= cursor.revision) return "duplicate";
    }

    if (isDurablePublication(publication)) {
      const next = advanceCursor(cursor, publication);
      this.cursors.set(channel, next);
      if (
        seq !== undefined &&
        this.gaps.has(channel) &&
        this.cursorReachedMaxSeen(channel)
      ) {
        this.gaps.delete(channel);
      }
    }
    if (isSelfEcho && echoKey !== null) {
      this.selfEchoes.delete(echoKey);
      this.pruneSelfEchoes(channel, seq ?? 0);
      return "echo";
    }

    switch (event.kind) {
      case "typing.updated": {
        if (event.typing) {
          recordTypingUser(
            this.typing,
            event.roomId,
            event.userId,
            this.now() + this.typingTtlMs,
          );
        } else {
          removeTypingUser(this.typing, event.roomId, event.userId);
        }
        this.rescheduleTypingTimer();
        break;
      }
      case "presence.updated": {
        this.presence.set(event.roomId, {
          roomId: event.roomId,
          userIds: [...new Set(event.userIds)].sort(),
          updatedAtMs: event.updatedAtMs,
        });
        break;
      }
      default: {
        this.appendLog(channel, publication, event);
        this.notifyEventListeners(event, publication);
        break;
      }
    }
    if (emit) this.emit();
    return "applied";
  }

  private appendLog(
    channel: string,
    publication: RealtimePublication,
    event: RealtimeEvent,
  ): void {
    if (this.maxLog === 0) return;
    const entry: RealtimeLogEntry = {
      id: this.nextLogId++,
      channel,
      receivedAtMs: this.now(),
      event,
    };
    if (publication.seq !== undefined) entry.seq = publication.seq;
    if (publication.revision !== undefined)
      entry.revision = publication.revision;
    this.logEntries.push(entry);
    if (this.logEntries.length > this.maxLog) {
      this.logEntries.splice(0, this.logEntries.length - this.maxLog);
    }
  }

  private clearRoomEphemeral(channel: string): void {
    const roomId = channel.startsWith("room:")
      ? channel.slice("room:".length)
      : null;
    if (!roomId) return;
    this.typing.delete(roomId);
    this.presence.delete(roomId);
    this.gaps.delete(channel);
    this.maxSeenSeq.delete(channel);
    this.clearSelfEchoes(channel);
    this.rescheduleTypingTimer();
  }

  private clearSelfEchoes(channel: string): void {
    clearChannelSelfEchoes(this.selfEchoes, channel);
  }

  private pruneSelfEchoes(channel: string, throughSeq: number): void {
    pruneChannelSelfEchoes(this.selfEchoes, channel, throughSeq);
  }

  private cursorReachedMaxSeen(channel: string): boolean {
    const maxSeen = this.maxSeenSeq.get(channel);
    if (maxSeen === undefined) return true;
    const cursor = this.cursors.get(channel);
    if (cursor?.seq !== undefined) return cursor.seq >= maxSeen;
    if (cursor?.revision !== undefined) return cursor.revision >= maxSeen;
    return false;
  }

  /* ---------------- typing expiry ---------------- */

  private rescheduleTypingTimer(): void {
    this.clearTypingTimer();
    if (this.closed) return;
    const soonest = soonestTypingExpiry(this.typing);
    if (soonest === Infinity) return;
    const delay = Math.max(0, soonest - this.now());
    this.typingTimer = this.scheduler.setTimeout(() => {
      this.timerSet = false;
      this.typingTimer = null;
      this.expireTyping();
    }, delay);
    this.timerSet = true;
  }

  protected clearTypingTimer(): void {
    if (!this.timerSet) return;
    this.scheduler.clearTimeout(this.typingTimer);
    this.typingTimer = null;
    this.timerSet = false;
  }

  private expireTyping(): void {
    if (this.closed) return;
    const changed = expireTypingUsers(this.typing, this.now());
    if (changed) this.emit();
    this.rescheduleTypingTimer();
  }

  /* ---------------- snapshot emission ---------------- */

  protected emit(): void {
    if (this.closed) return;
    this.snapshotCache = null;
    const snapshot = this.getSnapshot();
    this.notifySnapshotListeners(snapshot);
  }
}
