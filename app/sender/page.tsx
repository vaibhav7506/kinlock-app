/** Sender expired-unrefunded locks view, linking to `/locks/[id]` for refund. Roadmap M3-08. */

import { LagNotice } from "@/components/indexer/LagNotice";
import { t } from "@/lib/i18n/messages";
import { indexerHealth } from "@/lib/indexer";
import { publicConfig } from "@/lib/sdk";
import { SenderView } from "./SenderView";

export const dynamic = "force-dynamic";

export default async function Page() {
  let configured = false;
  let lagging = false;
  let lastBatchAt: string | null = null;
  try {
    configured = Boolean(publicConfig().NEXT_PUBLIC_INDEXER_URL);
    if (configured) {
      const health = await indexerHealth();
      lagging = health.lagging;
      lastBatchAt = health.lastBatchAt;
    }
  } catch {
    configured = false;
  }

  return (
    <main className="mx-auto max-w-xl p-4">
      <h1 className="text-2xl font-semibold">{t("pages.sender.title")}</h1>
      <p className="mt-2">{t("pages.sender.intro")}</p>
      {!configured ? (
        <p role="alert" className="mt-4">
          {t("pages.sender.indexerDown")}
        </p>
      ) : (
        <>
          <LagNotice lagging={lagging} />
          <SenderView initialLastBatchAt={lastBatchAt} />
        </>
      )}
    </main>
  );
}
