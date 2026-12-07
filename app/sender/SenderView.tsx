"use client";

import { AmountDisplay } from "@/components/money/AmountDisplay";
import { DateTimeDisplay } from "@/components/time/DateTimeDisplay";
import { ASSET_CODE } from "@/lib/constants";
import { shortAddress } from "@/lib/i18n/format";
import { t } from "@/lib/i18n/messages";
import type { IndexedLock } from "@/lib/indexer";
import { fromBaseUnits, publicConfig } from "@/lib/sdk";
import { parseIsoSeconds, refundableAmount } from "./sender-logic";
import { useSenderLocks } from "./useSenderLocks";

/** Sender view surfacing expired, unrefunded locks and linking to `/locks/[id]`. Roadmap M3-08. */
export function SenderView({ initialLastBatchAt }: { initialLastBatchAt: string | null }) {
  const s = useSenderLocks(initialLastBatchAt);

  if (!s.address) {
    return (
      <div className="mt-4 flex flex-col gap-2">
        <button
          type="button"
          onClick={s.connect}
          className="self-start rounded border px-4 py-2 font-medium"
        >
          {t("pages.sender.connect")}
        </button>
        {s.error ? (
          <p role="alert" className="font-medium">
            {t(s.error)}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="mt-4 flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          {t("pages.sender.connectedAs")}: <code title={s.address}>{shortAddress(s.address)}</code>
          <span className="sr-only">{s.address}</span>
        </span>
        <button
          type="button"
          onClick={s.refresh}
          disabled={s.phase === "loading"}
          className="rounded border px-3 py-1.5 text-sm font-medium disabled:opacity-50"
        >
          {t("pages.sender.refresh")}
        </button>
      </div>

      <p className="text-sm text-ink/70">{t("pages.sender.chainVerifyNote")}</p>

      {s.phase === "loading" ? <p role="status">{t("pages.sender.loading")}</p> : null}
      {s.phase === "readFailed" ? <p role="alert">{t("pages.sender.readFailed")}</p> : null}
      {s.phase === "ready" && s.locks.length === 0 ? <p>{t("pages.sender.empty")}</p> : null}
      {s.phase === "ready" && s.locks.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {s.locks.map((lock) => (
            <ExpiredLockRow key={lock.id} lock={lock} locale={s.locale} />
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function ExpiredLockRow({ lock, locale }: { lock: IndexedLock; locale: string }) {
  const usdc = publicConfig();
  const remainder = refundableAmount(lock);
  const expiresSeconds = parseIsoSeconds(lock.expiresAt) ?? 0n;
  const isUsdc = lock.token === usdc.NEXT_PUBLIC_USDC_CONTRACT_ID;

  return (
    <li className="flex flex-col gap-2 rounded border p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">
          {t("pages.sender.lockLabel")} {lock.id}
        </span>
        <span>{t(`pages.claim.state.${lock.state}`)}</span>
      </div>
      <div>
        {t("pages.sender.recipientLabel")}:{" "}
        <code title={lock.payout}>{shortAddress(lock.payout)}</code>
        <span className="sr-only">{lock.payout}</span>
      </div>
      <div>
        {t("pages.sender.refundableLabel")}:{" "}
        {isUsdc ? (
          <AmountDisplay
            decimal={fromBaseUnits(remainder)}
            assetCode={ASSET_CODE}
            issuer={usdc.NEXT_PUBLIC_USDC_ISSUER}
            locale={locale}
          />
        ) : (
          <span>
            {fromBaseUnits(remainder)} ({t("pages.claim.otherAsset")}:{" "}
            <code className="break-all">{lock.token}</code>)
          </span>
        )}
      </div>
      <div>
        {t("pages.sender.expiredLabel")}:{" "}
        <DateTimeDisplay unixSeconds={expiresSeconds} locale={locale} />
      </div>
      <a href={`/locks/${lock.id}`} className="self-start underline underline-offset-4">
        {t("pages.sender.viewLink")}
      </a>
    </li>
  );
}
