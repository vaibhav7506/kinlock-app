/**
 * Indexer list API, for LISTS ONLY (AGENTS.md §8.3, hard rule 3). Money-moving pages read the
 * chain through lib/sdk. `listPayees` runs from server components; `listLocks` also runs from the
 * browser (the payee dashboard doesn't know which payeeId to ask for until a wallet connects), so
 * its base URL follows the same same-origin-in-the-browser rule `lib/sdk.ts`'s `kinlockConfig`
 * uses, reached through `next.config.ts`'s `/locks` rewrite. Neither call needs CORS.
 */
import { z } from "zod";
import { publicConfig } from "@/lib/sdk";

const PayeeSchema = z.object({
  payeeId: z.string(),
  slug: z.string().nullable(),
  displayName: z.string().nullable(),
  category: z.enum(["School", "Rent"]),
  status: z.enum(["Active", "Suspended", "Revoked"]),
  payout: z.string(),
  attesterHandle: z.string().nullable(),
  country: z.string().nullable(),
  localCurrency: z.string().nullable(),
  city: z.string().nullable(),
});
export type IndexedPayee = z.infer<typeof PayeeSchema>;

const PayeesResponse = z.object({
  payees: z.array(PayeeSchema),
  next: z.string().nullable(),
});

/** Every payee the indexer knows, following pagination. Throws if the indexer can't be read. */
export async function listPayees(): Promise<IndexedPayee[]> {
  const base = publicConfig().NEXT_PUBLIC_INDEXER_URL;
  if (!base) throw new Error("NEXT_PUBLIC_INDEXER_URL is not set");
  const all: IndexedPayee[] = [];
  let after: string | null = null;
  do {
    const url = new URL("/payees", base);
    url.searchParams.set("limit", "100");
    if (after) url.searchParams.set("after", after);
    const response = await fetch(url, { next: { revalidate: 60 } });
    if (!response.ok) throw new Error(`indexer /payees: HTTP ${response.status}`);
    const page = PayeesResponse.parse(await response.json());
    all.push(...page.payees);
    after = page.next;
  } while (after);
  return all;
}

/** Payees a sender can pay: Active, with registry display data joined (hash-bound). */
export const payable = (payees: IndexedPayee[]) =>
  payees.filter((p) => p.status === "Active" && p.displayName !== null);

export const LOCK_STATES = ["Open", "Completed", "Refunded", "Declined"] as const;

const IndexedLockSchema = z.object({
  id: z.string(),
  sender: z.string(),
  payeeId: z.string().nullable(),
  payout: z.string(),
  token: z.string(),
  total: z.string(),
  released: z.string(),
  returned: z.string(),
  refHash: z.string(),
  state: z.enum(LOCK_STATES),
  endReason: z.string().nullable(),
  expiresAt: z.string(),
  createdAt: z.string(),
  createdTx: z.string(),
});
/** A lock as the list API returns it: ISO-8601 times, decimal-string amounts. Display only;
 *  distinct from `@kinlock/sdk`'s chain-read `Lock` (hard rule 3: that one is the one that counts
 *  for money-moving decisions). */
export type IndexedLock = z.infer<typeof IndexedLockSchema>;

const LocksResponse = z.object({
  locks: z.array(IndexedLockSchema),
  next: z.string().nullable(),
});

function indexerBase(): string {
  return typeof window === "undefined"
    ? (publicConfig().NEXT_PUBLIC_INDEXER_URL ?? "")
    : window.location.origin;
}

async function fetchLocks(
  params: Record<string, string>,
  throwOnError: boolean,
): Promise<IndexedLock[]> {
  const base = indexerBase();
  if (!base) {
    if (throwOnError) throw new Error("NEXT_PUBLIC_INDEXER_URL is not set");
    return [];
  }
  const all: IndexedLock[] = [];
  let before: string | null = null;
  try {
    do {
      const url = new URL("/locks", base);
      for (const [key, value] of Object.entries(params)) {
        url.searchParams.set(key, value);
      }
      url.searchParams.set("limit", "100");
      if (before) url.searchParams.set("before", before);
      const response = await fetch(url);
      if (!response.ok) throw new Error(`indexer /locks: HTTP ${response.status}`);
      const page = LocksResponse.parse(await response.json());
      all.push(...page.locks);
      before = page.next;
    } while (before);
    return all;
  } catch (error) {
    if (throwOnError) throw error;
    return [];
  }
}

/** A payee's locks, newest first, optionally narrowed to one state. Falls back to empty list if indexer can't be read. */
export async function listLocks(
  payeeId: string,
  state?: (typeof LOCK_STATES)[number],
): Promise<IndexedLock[]> {
  const params: Record<string, string> = { payee_id: payeeId };
  if (state) params.state = state;
  return fetchLocks(params, false);
}

/**
 * A sender's locks, optionally narrowed to one state (display/discovery only; hard rule 3).
 * Throws when the indexer cannot be reached so callers can render an error state.
 */
export async function listSenderLocks(
  sender: string,
  state?: (typeof LOCK_STATES)[number],
): Promise<IndexedLock[]> {
  const params: Record<string, string> = { sender };
  if (state) params.state = state;
  return fetchLocks(params, true);
}

/** Newest first, matching the indexer's own pagination order. */
export const byNewest = (locks: IndexedLock[]): IndexedLock[] =>
  [...locks].sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? 1 : -1));

/**
 * Finds the lock a pending send created, for a sender whose browser lost the tx hash
 * (B1, e.g. the tab closed between submission and saving it). Only an exact ref_hash
 * match for this sender counts, and only when exactly one lock matches: an ambiguous
 * result stays unrecovered rather than pointing the claim link at someone else's lock.
 */
export async function findLockIdForPending(
  sender: string,
  payeeId: string | null,
  refHash: string,
): Promise<string | null> {
  const base = indexerBase();
  if (!base) return null;
  try {
    const url = new URL("/locks", base);
    url.searchParams.set("ref_hash", refHash);
    url.searchParams.set("sender", sender);
    if (payeeId) url.searchParams.set("payee_id", payeeId);
    url.searchParams.set("limit", "10");
    const response = await fetch(url);
    if (!response.ok) throw new Error(`indexer /locks: HTTP ${response.status}`);
    const page = LocksResponse.parse(await response.json());
    const matches = page.locks.filter((l) => l.refHash === refHash && l.sender === sender);
    const [only] = matches;
    return matches.length === 1 && only ? only.id : null;
  } catch {
    return null;
  }
}

const HealthResponse = z.object({
  status: z.enum(["ok", "lagging", "unknown"]),
  indexedLedger: z.number().nullable(),
  latestLedger: z.number().nullable(),
  lagLedgers: z.number().nullable(),
  lastBatchAt: z.string().nullable(),
});

export interface IndexerHealth {
  lagging: boolean;
  lastBatchAt: string | null;
}

/**
 * Indexer health summary: lag status plus `lastBatchAt` (display/reference only, hard rule 3).
 * Defaults to lagging on any failure so a broken health check never hides real lag.
 */
export async function indexerHealth(): Promise<IndexerHealth> {
  const url = publicConfig().NEXT_PUBLIC_INDEXER_URL;
  if (!url) return { lagging: false, lastBatchAt: null };
  try {
    const response = await fetch(new URL("/health", url));
    if (!response.ok) return { lagging: true, lastBatchAt: null };
    const health = HealthResponse.parse(await response.json());
    return { lagging: health.status !== "ok", lastBatchAt: health.lastBatchAt };
  } catch {
    return { lagging: true, lastBatchAt: null };
  }
}

/**
 * Whether indexer-backed lists (payee/lock displays, never money-moving decisions) might be
 * stale. Never blocks anything: `preflight`'s blocking checks and every claim/release/refund read
 * chain state directly (hard rule 3), so a lagging indexer only means a list looks a little old,
 * never that an unsafe action is allowed through. Defaults to "yes, treat as possibly stale" on
 * any failure, so a broken health check never silently hides a real lag.
 */
export async function indexerLagging(): Promise<boolean> {
  return (await indexerHealth()).lagging;
}
