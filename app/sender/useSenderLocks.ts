/**
 * State for the sender's expired-locks list (kept out of the .tsx so it holds markup only).
 * Lists come from the indexer (hard rule 3) and link into `/locks/[id]` for chain-verified refund.
 * Roadmap M3-08.
 */
import { useEffect, useRef, useState } from "react";
import type { MessageKey } from "@/lib/i18n/messages";
import { type IndexedLock, listSenderLocks } from "@/lib/indexer";
import { latestLedgerTime, publicConfig } from "@/lib/sdk";
import { createDefaultWalletAdapter, type WalletAdapter } from "@/lib/wallet";
import { expiredUnrefundedLocks, resolveReferenceSeconds } from "./sender-logic";

type Phase = "connect" | "loading" | "readFailed" | "ready";

export function useSenderLocks(initialLastBatchAt: string | null) {
  const wallet = useRef<WalletAdapter | null>(null);
  const [locale, setLocale] = useState("en");
  const [address, setAddress] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>("connect");
  const [locks, setLocks] = useState<IndexedLock[]>([]);
  const [error, setError] = useState<MessageKey | null>(null);

  useEffect(() => setLocale(navigator.language), []);

  async function load(sender: string) {
    setPhase("loading");
    try {
      const [openLocks, chainSeconds] = await Promise.all([
        listSenderLocks(sender, "Open"),
        latestLedgerTime(),
      ]);
      const referenceSeconds = resolveReferenceSeconds(chainSeconds, initialLastBatchAt);
      setLocks(expiredUnrefundedLocks(openLocks, referenceSeconds));
      setPhase("ready");
    } catch {
      setPhase("readFailed");
    }
  }

  async function connect() {
    setError(null);
    wallet.current ??= await createDefaultWalletAdapter(publicConfig().networkPassphrase);
    try {
      const addr = await wallet.current.connect();
      setAddress(addr);
      await load(addr);
    } catch {
      setError("pages.sender.connectError");
    }
  }

  async function refresh() {
    if (!address) return;
    await load(address);
  }

  return {
    address,
    locale,
    phase,
    locks,
    error,
    connect,
    refresh,
  };
}
