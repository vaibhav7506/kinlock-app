/**
 * Pure filtering and reference-time helpers for the sender's expired-unrefunded locks view.
 * Discovery only (hard rule 3): `/locks/[id]` reads live chain state before permitting a refund.
 * Roadmap M3-08.
 */
import { byNewest, type IndexedLock } from "@/lib/indexer";

/** Parse an ISO-8601 timestamp to whole Unix seconds, or null if missing/invalid. */
export function parseIsoSeconds(iso: string | null | undefined): bigint | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return BigInt(Math.floor(ms / 1000));
}

/** Remaining base units that could be refunded on an open lock (0n if none). */
export function refundableAmount(lock: IndexedLock): bigint {
  const remainder = BigInt(lock.total) - BigInt(lock.released) - BigInt(lock.returned);
  return remainder > 0n ? remainder : 0n;
}

/**
 * True when an indexed lock is still Open, has a non-zero refundable remainder, and its
 * expiry instant has been reached (`referenceUnixSeconds >= expiresAt`, matching ADR-0016).
 */
export function isExpiredUnrefunded(lock: IndexedLock, referenceUnixSeconds: bigint): boolean {
  if (lock.state !== "Open") return false;
  if (refundableAmount(lock) <= 0n) return false;
  const expiresAt = parseIsoSeconds(lock.expiresAt);
  return expiresAt !== null && referenceUnixSeconds >= expiresAt;
}

/** Filter to expired, unrefunded locks and sort newest first. */
export function expiredUnrefundedLocks(
  locks: IndexedLock[],
  referenceUnixSeconds: bigint,
): IndexedLock[] {
  return byNewest(locks.filter((lock) => isExpiredUnrefunded(lock, referenceUnixSeconds)));
}

/**
 * Prefer chain ledger time (then indexer batch time) over the client clock so local clock skew
 * doesn't falsely surface or hide expired locks before `/locks/[id]` checks the chain.
 */
export function resolveReferenceSeconds(
  chainSeconds: bigint | null,
  indexerLastBatchAt: string | null,
  fallbackNowSeconds: () => bigint = () => BigInt(Math.floor(Date.now() / 1000)),
): bigint {
  if (chainSeconds !== null) return chainSeconds;
  const indexerSeconds = parseIsoSeconds(indexerLastBatchAt);
  if (indexerSeconds !== null) return indexerSeconds;
  return fallbackNowSeconds();
}
