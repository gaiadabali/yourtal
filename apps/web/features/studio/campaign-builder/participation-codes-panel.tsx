"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import {
  BROADCAST_MEDIA,
  CODE_CHANNELS,
  CODE_KINDS,
  MAX_BATCH_SIZE,
} from "@yourtal/contracts/participation";
import type { BroadcastMedium, CodeKind } from "@yourtal/contracts/participation";
import type { CodeBatch } from "@yourtal/contracts/profile/api";
import { Badge } from "@yourtal/ui/badge";
import { Button } from "@yourtal/ui/button";
import { Input } from "@yourtal/ui/input";
import { NativeSelect } from "@yourtal/ui/native-select";
import type { ApiResult } from "@/lib/api/api-fetch";
import type { ExportCodesResult, NewCodeBatch } from "./campaign-channel-actions";

export interface ParticipationCodesActions {
  list: () => Promise<ApiResult<{ batches: CodeBatch[] }>>;
  create: (batch: NewCodeBatch, idempotencyKey: string) => Promise<ApiResult<CodeBatch>>;
  exportBatch: (batchId: string) => Promise<ExportCodesResult>;
}

export interface ParticipationCodesPanelProps {
  /** The campaign's own channel, offered first in the form. */
  defaultChannel: string;
  readOnly?: boolean;
  actions: ParticipationCodesActions;
}

/** Hands a CSV to the browser as a file. */
function download(csv: string, filename: string): void {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * Codes for the off-line channels: make a batch (one use per code, or one shared code once per
 * member), see how many have been entered, completed or voided, and export the codes once. The
 * export is confirmed first because the API will not give the codes a second time.
 */
export function ParticipationCodesPanel({
  defaultChannel,
  readOnly,
  actions,
}: ParticipationCodesPanelProps) {
  const t = useTranslations("participation");
  const [batches, setBatches] = useState<CodeBatch[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [channel, setChannel] = useState<string>(
    (CODE_CHANNELS as readonly string[]).includes(defaultChannel) ? defaultChannel : "text_reply",
  );
  const [medium, setMedium] = useState<BroadcastMedium>("tv");
  const [kind, setKind] = useState<CodeKind>("one_use");
  const [count, setCount] = useState("100");
  const [label, setLabel] = useState("");
  const [creating, setCreating] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void actions.list().then((result) => {
      if (!live) return;
      if (result.ok) setBatches(result.data.batches);
      else setLoadFailed(true);
    });
    return () => {
      live = false;
    };
    // The actions are bound once by the caller.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const shared = kind === "per_member";
  // Reports tell TV from radio, so a broadcast batch says which one it was.
  const broadcast = channel === "broadcast_response";
  const parsed = Number(count);
  const countValid =
    shared || (Number.isInteger(parsed) && parsed >= 1 && parsed <= MAX_BATCH_SIZE);

  async function create(event: React.SyntheticEvent) {
    event.preventDefault();
    if (!countValid || creating) return;
    setCreating(true);
    setMessage(null);
    const result = await actions.create(
      {
        channel,
        kind,
        count: shared ? 1 : parsed,
        label: label.trim(),
        ...(broadcast ? { medium } : {}),
      },
      crypto.randomUUID(),
    );
    setCreating(false);
    if (result.ok) {
      setBatches((previous) => [result.data, ...(previous ?? [])]);
      setLabel("");
      setMessage({ tone: "ok", text: t("codes.created") });
    } else {
      setMessage({ tone: "error", text: t("codes.error.generic") });
    }
  }

  async function exportOnce(batch: CodeBatch) {
    setExporting(batch.id);
    setMessage(null);
    const result = await actions.exportBatch(batch.id);
    setExporting(null);
    setConfirming(null);
    if (result.ok) {
      download(result.csv, result.filename);
      setBatches((previous) =>
        (previous ?? []).map((item) => (item.id === batch.id ? { ...item, exported: true } : item)),
      );
    } else {
      if (result.code === "already_exported") {
        setBatches((previous) =>
          (previous ?? []).map((item) =>
            item.id === batch.id ? { ...item, exported: true } : item,
          ),
        );
      }
      setMessage({
        tone: "error",
        text: t(
          `codes.error.${result.code === "already_exported" ? "already_exported" : "generic"}`,
        ),
      });
    }
  }

  return (
    <section aria-labelledby="codes-heading" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h3 id="codes-heading" className="text-label font-sans text-fg">
          {t("codes.heading")}
        </h3>
        <p className="text-xs font-sans text-fg-muted">{t("codes.intro")}</p>
      </div>

      {readOnly === true ? null : (
        <form onSubmit={(event) => void create(event)} noValidate className="flex flex-col gap-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <NativeSelect
              label={t("codes.channelLabel")}
              value={channel}
              onChange={(event) => setChannel(event.target.value)}
            >
              {CODE_CHANNELS.map((code) => (
                <option key={code} value={code}>
                  {t(`channels.${code}`)}
                </option>
              ))}
            </NativeSelect>
            {broadcast ? (
              <NativeSelect
                label={t("codes.mediumLabel")}
                value={medium}
                onChange={(event) => setMedium(event.target.value as BroadcastMedium)}
              >
                {BROADCAST_MEDIA.map((code) => (
                  <option key={code} value={code}>
                    {t(`media.${code}`)}
                  </option>
                ))}
              </NativeSelect>
            ) : null}
            <NativeSelect
              label={t("codes.kindLabel")}
              value={kind}
              onChange={(event) => setKind(event.target.value as CodeKind)}
            >
              {CODE_KINDS.map((code) => (
                <option key={code} value={code}>
                  {t(`kinds.${code}`)}
                </option>
              ))}
            </NativeSelect>
            <Input
              label={t("codes.countLabel")}
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX_BATCH_SIZE}
              value={shared ? "1" : count}
              disabled={shared}
              onChange={(event) => setCount(event.target.value)}
              helpText={
                shared ? t("codes.countSharedHelp") : t("codes.countHelp", { max: MAX_BATCH_SIZE })
              }
              {...(countValid
                ? {}
                : { errorMessage: t("codes.countInvalid", { max: MAX_BATCH_SIZE }) })}
            />
            <Input
              label={t("codes.labelLabel")}
              value={label}
              maxLength={80}
              onChange={(event) => setLabel(event.target.value)}
              helpText={t("codes.labelHelp")}
            />
          </div>
          <div>
            <Button type="submit" loading={creating} disabled={!countValid}>
              {t("codes.generate")}
            </Button>
          </div>
        </form>
      )}

      {message === null ? null : (
        <p
          role={message.tone === "error" ? "alert" : "status"}
          className={
            message.tone === "error" ? "text-body-sm text-danger" : "text-body-sm text-fg-muted"
          }
        >
          {message.text}
        </p>
      )}

      <div className="flex flex-col gap-2">
        <h4 className="text-label font-sans text-fg">{t("codes.listHeading")}</h4>
        {loadFailed ? (
          <p role="alert" className="text-body-sm text-danger">
            {t("codes.loadError")}
          </p>
        ) : batches === null ? null : batches.length === 0 ? (
          <p className="text-body-sm text-fg-muted">{t("codes.empty")}</p>
        ) : (
          <ul aria-label={t("codes.listCaption")} className="flex flex-col gap-3">
            {batches.map((batch) => {
              const name = batch.label === "" ? t("codes.noLabel") : batch.label;
              return (
                <li
                  key={batch.id}
                  className="flex flex-col gap-2 rounded-card border border-border-subtle bg-surface p-3"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-label font-sans text-fg">{name}</span>
                    <Badge variant="outline">{t(`channels.${batch.channel}`)}</Badge>
                    {batch.medium ? (
                      <Badge variant="outline">{t(`media.${batch.medium}`)}</Badge>
                    ) : null}
                    <Badge variant="outline">{t(`kinds.${batch.kind}`)}</Badge>
                    {batch.exported ? (
                      <Badge variant="secondary">{t("codes.exported")}</Badge>
                    ) : null}
                  </div>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-body-sm sm:grid-cols-4">
                    {(
                      [
                        ["count", batch.count],
                        ["verified", batch.redemptions.verified],
                        ["completed", batch.redemptions.completed],
                        ["voided", batch.redemptions.voided],
                      ] as const
                    ).map(([field, value]) => (
                      <div key={field} className="flex flex-col">
                        <dt className="text-caption text-fg-muted">{t(`codes.col.${field}`)}</dt>
                        <dd className="text-fg">{value}</dd>
                      </div>
                    ))}
                  </dl>
                  {readOnly === true || batch.exported ? null : confirming === batch.id ? (
                    <div className="flex flex-col gap-2">
                      <p role="status" className="text-body-sm text-fg-muted">
                        {t("codes.exportWarning")}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          loading={exporting === batch.id}
                          onClick={() => void exportOnce(batch)}
                        >
                          {t("codes.exportConfirm")}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setConfirming(null)}>
                          {t("codes.exportCancel")}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <Button
                        size="sm"
                        variant="secondary"
                        aria-label={t("codes.exportLabel", { label: name })}
                        onClick={() => setConfirming(batch.id)}
                      >
                        {t("codes.export")}
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
