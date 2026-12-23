/* Self-echo bookkeeping for the realtime client's durable ordering cursor.
 * Owned by core/realtime; pure TS with no DOM/Qwik access. */

export function selfEchoKey(
  channel: string,
  seq: number | undefined,
): string | null {
  return seq !== undefined ? `${channel}#${seq}` : null;
}

export function clearChannelSelfEchoes(
  selfEchoes: Set<string>,
  channel: string,
): void {
  const prefix = `${channel}#`;
  for (const key of [...selfEchoes]) {
    if (key.startsWith(prefix)) selfEchoes.delete(key);
  }
}

export function pruneChannelSelfEchoes(
  selfEchoes: Set<string>,
  channel: string,
  throughSeq: number,
): void {
  const prefix = `${channel}#`;
  for (const key of [...selfEchoes]) {
    if (!key.startsWith(prefix)) continue;
    const seq = Number(key.slice(prefix.length));
    if (!Number.isFinite(seq) || seq <= throughSeq) selfEchoes.delete(key);
  }
}
