import { describe, expect, it } from "vitest";
import type { IndexedLock } from "@/lib/indexer";
import {
  expiredUnrefundedLocks,
  isExpiredUnrefunded,
  parseIsoSeconds,
  refundableAmount,
  resolveReferenceSeconds,
} from "./sender-logic";

const lock = (over: Partial<IndexedLock> = {}): IndexedLock => ({
  id: "1",
  sender: "GBBUI4N57S3TBUZTUKQPKWY5DERT2ZHQN4LLQZ747W7CD5HU3FGHWDH3",
  payeeId: "aa".repeat(32),
  payout: "GDPUY733T3UNZWG4EQMEBHBDGKD33YSFPOI2RB4AIK2JMOENKEXWK7ZG",
  token: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  total: "10000000",
  released: "0",
  returned: "0",
  refHash: "bb".repeat(32),
  state: "Open",
  endReason: null,
  expiresAt: "2026-10-24T12:00:00.000Z",
  createdAt: "2026-10-01T00:00:00.000Z",
  createdTx: "cc".repeat(32),
  ...over,
});

const EXPIRES_SEC = BigInt(Math.floor(Date.parse("2026-10-24T12:00:00.000Z") / 1000));

describe("parseIsoSeconds", () => {
  it("parses valid ISO timestamps to Unix seconds", () => {
    expect(parseIsoSeconds("2026-10-24T12:00:00.000Z")).toBe(EXPIRES_SEC);
  });

  it("returns null for empty or invalid timestamps", () => {
    expect(parseIsoSeconds(null)).toBeNull();
    expect(parseIsoSeconds(undefined)).toBeNull();
    expect(parseIsoSeconds("not-a-date")).toBeNull();
  });
});

describe("refundableAmount", () => {
  it("computes remaining amount after partial releases and returns", () => {
    expect(refundableAmount(lock({ total: "1000", released: "350", returned: "100" }))).toBe(550n);
  });

  it("clamps to zero when nothing remains", () => {
    expect(refundableAmount(lock({ total: "1000", released: "1000", returned: "0" }))).toBe(0n);
    expect(refundableAmount(lock({ total: "1000", released: "700", returned: "400" }))).toBe(0n);
  });
});

describe("isExpiredUnrefunded", () => {
  it("matches strict expiry boundary (now >= expiresAt)", () => {
    expect(isExpiredUnrefunded(lock(), EXPIRES_SEC - 1n)).toBe(false);
    expect(isExpiredUnrefunded(lock(), EXPIRES_SEC)).toBe(true);
  });

  it("excludes already refunded, completed, or declined locks even when expired", () => {
    for (const state of ["Refunded", "Completed", "Declined"] as const) {
      expect(isExpiredUnrefunded(lock({ state }), EXPIRES_SEC + 100n)).toBe(false);
    }
  });

  it("includes partially released open locks with a positive remainder", () => {
    const partial = lock({ total: "1000", released: "400", returned: "0" });
    expect(isExpiredUnrefunded(partial, EXPIRES_SEC)).toBe(true);
  });

  it("excludes open locks with zero remaining balance", () => {
    const empty = lock({ total: "1000", released: "1000", returned: "0" });
    expect(isExpiredUnrefunded(empty, EXPIRES_SEC)).toBe(false);
  });
});

describe("expiredUnrefundedLocks", () => {
  it("filters to expired unrefunded locks and sorts newest first", () => {
    const locks = [
      lock({ id: "2", state: "Open", expiresAt: "2026-10-24T12:00:00.000Z" }),
      lock({ id: "9", state: "Refunded", expiresAt: "2026-10-24T12:00:00.000Z" }),
      lock({ id: "12", state: "Open", expiresAt: "2026-10-24T11:00:00.000Z" }),
      lock({ id: "15", state: "Open", expiresAt: "2026-10-25T12:00:00.000Z" }),
    ];
    expect(expiredUnrefundedLocks(locks, EXPIRES_SEC).map((l) => l.id)).toEqual(["12", "2"]);
  });
});

describe("resolveReferenceSeconds", () => {
  it("prefers chain time over indexer and client clock", () => {
    expect(resolveReferenceSeconds(500n, "2026-10-24T12:00:00.000Z", () => 999n)).toBe(500n);
  });

  it("falls back to indexer lastBatchAt when chain time is unavailable", () => {
    expect(resolveReferenceSeconds(null, "2026-10-24T12:00:00.000Z", () => 999n)).toBe(EXPIRES_SEC);
  });

  it("falls back to provided clock only when both chain and indexer times are absent", () => {
    expect(resolveReferenceSeconds(null, null, () => 999n)).toBe(999n);
  });
});
