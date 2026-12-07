import { afterEach, describe, expect, it, vi } from "vitest";

const { publicConfig } = vi.hoisted(() => ({ publicConfig: vi.fn() }));
vi.mock("@/lib/sdk", () => ({ publicConfig }));
publicConfig.mockReturnValue({ NEXT_PUBLIC_INDEXER_URL: "https://indexer.example" });

const {
  findLockIdForPending,
  indexerHealth,
  indexerLagging,
  listPayees,
  listLocks,
  listSenderLocks,
} = await import("./index");

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("indexerLagging", () => {
  it("is false when the indexer reports ok", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          status: "ok",
          indexedLedger: 10,
          latestLedger: 10,
          lagLedgers: 0,
          lastBatchAt: "2026-10-08T00:00:00.000Z",
        }),
      }),
    );
    expect(await indexerLagging()).toBe(false);
  });

  it("is true when the indexer reports lagging", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          status: "lagging",
          indexedLedger: 5,
          latestLedger: 20,
          lagLedgers: 15,
          lastBatchAt: "2026-10-08T00:00:00.000Z",
        }),
      }),
    );
    expect(await indexerLagging()).toBe(true);
  });

  it("is true when the health endpoint returns a non-ok HTTP status", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));
    expect(await indexerLagging()).toBe(true);
  });

  it("is true when the health check itself fails (never hides a real lag)", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network down")));
    expect(await indexerLagging()).toBe(true);
  });

  it("is false when no indexer URL is configured", async () => {
    publicConfig.mockReturnValueOnce({ NEXT_PUBLIC_INDEXER_URL: undefined });
    expect(await indexerLagging()).toBe(false);
  });
});

describe("listPayees", () => {
  it("returns indexer payees when the indexer responds successfully", async () => {
    const mockPayee = {
      payeeId: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      slug: "custom-academy",
      displayName: "Custom Academy",
      category: "School",
      status: "Active",
      payout: "GAYO5N5L7CH5MQF255ZAR57N4OB6H6GZ6J33A7264O6M3D6GFF5K3L4O",
      attesterHandle: "custom-attester",
      country: "KE",
      localCurrency: "KES",
      city: "Nairobi",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          payees: [mockPayee],
          next: null,
        }),
      }),
    );
    const payees = await listPayees();
    expect(payees).toEqual([mockPayee]);
  });

  it("throws when indexer returns a non-ok HTTP status (e.g. 404)", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 404 }));
    await expect(listPayees()).rejects.toThrow("indexer /payees: HTTP 404");
  });

  it("throws when indexer fetch rejects (e.g. network down)", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("fetch failed")));
    await expect(listPayees()).rejects.toThrow("fetch failed");
  });

  it("throws when no indexer URL is configured", async () => {
    publicConfig.mockReturnValueOnce({ NEXT_PUBLIC_INDEXER_URL: undefined });
    await expect(listPayees()).rejects.toThrow("NEXT_PUBLIC_INDEXER_URL is not set");
  });
});

describe("findLockIdForPending", () => {
  const SENDER = "GBBUI4N57S3TBUZTUKQPKWY5DERT2ZHQN4LLQZ747W7CD5HU3FGHWDH3";
  const REF_HASH = "dee2634ab9acdbfff6fe5c0595fcda66c0897d1c6968c290745da4f384e3ee5e";
  const lock = {
    id: "7",
    sender: SENDER,
    payeeId: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    payout: "GAYO5N5L7CH5MQF255ZAR57N4OB6H6GZ6J33A7264O6M3D6GFF5K3L4O",
    token: "CCSHDQFRYFC3AHV5NE6ULQW6X2CMG5RPANBORDXJGSUD6UKECASJQBRI",
    total: "100000000",
    released: "0",
    returned: "0",
    refHash: REF_HASH,
    state: "Open",
    endReason: null,
    expiresAt: "2026-10-24T12:00:00.000Z",
    createdAt: "2026-10-17T09:00:00.000Z",
    createdTx: "a1b2c3d4e5f60718293a4b5c6d7e8f90123456789abcdef0123456789abcdef0",
  };

  it("returns the single lock that matches this sender and ref_hash", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ locks: [lock], next: null }) }),
    );
    expect(await findLockIdForPending(SENDER, lock.payeeId, REF_HASH)).toBe("7");
  });

  it("returns null when the lock belongs to another sender", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ locks: [lock], next: null }) }),
    );
    expect(await findLockIdForPending("GOTHER", lock.payeeId, REF_HASH)).toBeNull();
  });

  it("returns null when more than one lock matches (never guesses)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ locks: [lock, { ...lock, id: "8" }], next: null }),
      }),
    );
    expect(await findLockIdForPending(SENDER, lock.payeeId, REF_HASH)).toBeNull();
  });

  it("returns null when the indexer can't be read", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network error")));
    expect(await findLockIdForPending(SENDER, lock.payeeId, REF_HASH)).toBeNull();
  });
});

describe("listLocks", () => {
  it("returns indexer locks when the indexer responds successfully", async () => {
    const mockLock = {
      id: "1",
      sender: "GBBUI4N57S3TBUZTUKQPKWY5DERT2ZHQN4LLQZ747W7CD5HU3FGHWDH3",
      payeeId: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      payout: "GAYO5N5L7CH5MQF255ZAR57N4OB6H6GZ6J33A7264O6M3D6GFF5K3L4O",
      token: "CCSHDQFRYFC3AHV5NE6ULQW6X2CMG5RPANBORDXJGSUD6UKECASJQBRI",
      total: "100000000",
      released: "0",
      returned: "0",
      refHash: "dee2634ab9acdbfff6fe5c0595fcda66c0897d1c6968c290745da4f384e3ee5e",
      state: "Open",
      endReason: null,
      expiresAt: "2026-10-24T12:00:00.000Z",
      createdAt: "2026-10-17T09:00:00.000Z",
      createdTx: "a1b2c3d4e5f60718293a4b5c6d7e8f90123456789abcdef0123456789abcdef0",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          locks: [mockLock],
          next: null,
        }),
      }),
    );
    const locks = await listLocks(
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    );
    expect(locks).toEqual([mockLock]);
  });

  it("returns empty array when indexer returns a non-ok HTTP status", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 500 }));
    const locks = await listLocks("some-payee");
    expect(locks).toEqual([]);
  });

  it("returns empty array when indexer fetch rejects", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network error")));
    const locks = await listLocks("some-payee");
    expect(locks).toEqual([]);
  });
});

describe("indexerHealth", () => {
  it("returns lag status and lastBatchAt from /health", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          status: "ok",
          indexedLedger: 10,
          latestLedger: 10,
          lagLedgers: 0,
          lastBatchAt: "2026-10-08T00:00:00.000Z",
        }),
      }),
    );
    expect(await indexerHealth()).toEqual({
      lagging: false,
      lastBatchAt: "2026-10-08T00:00:00.000Z",
    });
  });
});

describe("listSenderLocks", () => {
  const SENDER = "GBBUI4N57S3TBUZTUKQPKWY5DERT2ZHQN4LLQZ747W7CD5HU3FGHWDH3";
  const mockLock = {
    id: "1",
    sender: SENDER,
    payeeId: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    payout: "GAYO5N5L7CH5MQF255ZAR57N4OB6H6GZ6J33A7264O6M3D6GFF5K3L4O",
    token: "CCSHDQFRYFC3AHV5NE6ULQW6X2CMG5RPANBORDXJGSUD6UKECASJQBRI",
    total: "100000000",
    released: "0",
    returned: "0",
    refHash: "dee2634ab9acdbfff6fe5c0595fcda66c0897d1c6968c290745da4f384e3ee5e",
    state: "Open",
    endReason: null,
    expiresAt: "2026-10-24T12:00:00.000Z",
    createdAt: "2026-10-17T09:00:00.000Z",
    createdTx: "a1b2c3d4e5f60718293a4b5c6d7e8f90123456789abcdef0123456789abcdef0",
  };

  it("paginates all locks for a sender with optional state filter", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ locks: [mockLock], next: "1" }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ locks: [{ ...mockLock, id: "2" }], next: null }),
      });
    vi.stubGlobal("fetch", fetchMock);

    const locks = await listSenderLocks(SENDER, "Open");
    expect(locks.map((l) => l.id)).toEqual(["1", "2"]);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      new URL(`https://indexer.example/locks?sender=${SENDER}&state=Open&limit=100`),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      new URL(`https://indexer.example/locks?sender=${SENDER}&state=Open&limit=100&before=1`),
    );
  });

  it("throws when indexer returns a non-ok HTTP status", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 503 }));
    await expect(listSenderLocks(SENDER, "Open")).rejects.toThrow("indexer /locks: HTTP 503");
  });

  it("throws when indexer fetch rejects", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network error")));
    await expect(listSenderLocks(SENDER, "Open")).rejects.toThrow("network error");
  });

  it("throws when no indexer URL is configured", async () => {
    publicConfig.mockReturnValueOnce({ NEXT_PUBLIC_INDEXER_URL: undefined });
    await expect(listSenderLocks(SENDER)).rejects.toThrow("NEXT_PUBLIC_INDEXER_URL is not set");
  });
});
