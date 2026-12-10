"use client";

import { ProvenanceBadge } from "@gpi/ui";
import { useState } from "react";
import { Card, ErrorState, PageHeader, Skeleton, inputClass } from "@/components/ui";
import { useMe, useSourceActions, useSources } from "@/lib/hooks";
import { formatNumber, useI18n, type MessageKey } from "@/lib/i18n";
import type { ImportResult, SourceInfo } from "@/lib/types";

export default function SourcesPage() {
  const { t } = useI18n();
  const me = useMe();
  const allowed = me.data?.permissions.includes("sources:read") ?? false;
  const q = useSources(allowed);

  if (me.isPending) return <Skeleton className="h-64" />;
  if (!allowed) return <PageHeader title={t("src_title")} subtitle={t("src_noAccess")} />;
  return (
    <div>
      <PageHeader title={t("src_title")} />
      {q.isError && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
      {q.isPending && <Skeleton className="h-64" />}
      <div className="space-y-4">
        {q.data?.map((s) => (
          <SourceCard
            key={s.key}
            source={s}
            canManage={me.data!.permissions.includes("sources:manage")}
          />
        ))}
      </div>
    </div>
  );
}

function SourceCard({ source: s, canManage }: { source: SourceInfo; canManage: boolean }) {
  const { t, locale } = useI18n();
  const actions = useSourceActions();
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [secret, setSecret] = useState("");

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    setResult(null);
    const format = file.name.toLowerCase().endsWith(".json") ? "json" : "csv";
    actions.importFile.mutate(
      { key: s.key, country: "BD", format, content: await file.text(), fileName: file.name },
      { onSuccess: setResult, onError: (e) => setError(e.message) },
    );
  }

  const field = s.requiredCredentials[0];
  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="font-semibold">{s.name}</h2>
          <span className="rounded-full bg-[var(--color-muted)] px-2 py-0.5 text-xs">
            {t(`mode_${s.mode}` as MessageKey)}
          </span>
          <span className="text-xs text-[var(--color-muted-foreground)]">
            {t(s.status === "enabled" ? "status_enabled" : "status_disabled")}
          </span>
        </div>
        {canManage && s.mode !== "unavailable" && (
          <button
            className="rounded-md border border-[var(--color-border)] px-3 py-1.5 text-sm hover:bg-[var(--color-muted)]"
            onClick={() =>
              actions.setStatus.mutate(
                { key: s.key, status: s.status === "enabled" ? "disabled" : "enabled" },
                { onError: (e) => setError(e.message) },
              )
            }
          >
            {t(s.status === "enabled" ? "src_disable" : "src_enable")}
          </button>
        )}
      </div>
      <p className="text-sm text-[var(--color-muted-foreground)]">{s.availabilityNote}</p>
      {s.quotaUsedToday !== null && (
        <p className="text-xs">
          {t("src_quota")}: {formatNumber(locale, s.quotaUsedToday)}
          {s.dailyQuota ? ` / ${formatNumber(locale, s.dailyQuota)}` : ""}
        </p>
      )}

      {canManage && field && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            actions.setCredentials.mutate(
              { key: s.key, field, value: secret },
              { onSuccess: () => setSecret(""), onError: (err) => setError(err.message) },
            );
          }}
        >
          <label className="min-w-64 flex-1 space-y-1 text-sm">
            <span className="font-medium">
              {t("src_credentials")} ({field}){" "}
              {s.credentialsConfigured && (
                <ProvenanceBadge provenance="verified" label={t("prov_verified")} />
              )}
            </span>
            <input
              className={inputClass}
              type="password"
              autoComplete="off"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
            />
          </label>
          <button
            disabled={!secret}
            className="rounded-md bg-[var(--color-primary)] px-3 py-2 text-sm text-[var(--color-primary-foreground)] disabled:opacity-50"
          >
            {t("src_saveCredentials")}
          </button>
        </form>
      )}

      {canManage && s.importProfile && (
        <div className="space-y-2">
          <label className="block space-y-1 text-sm">
            <span className="font-medium">{t("src_import")}</span>
            <input
              className={inputClass}
              type="file"
              accept=".csv,.json"
              aria-label={t("src_chooseFile")}
              disabled={s.status !== "enabled"}
              onChange={(e) => void onFile(e.target.files?.[0])}
            />
          </label>
          <p className="text-xs text-[var(--color-muted-foreground)]">
            {t("src_columns")}:{" "}
            {s.importColumns.map((c) => `${c.name}${c.required ? "*" : ""}`).join(", ")}
          </p>
        </div>
      )}
      {s.setupInstructions.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">{t("src_setup")}</summary>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-[var(--color-muted-foreground)]">
            {s.setupInstructions.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ol>
        </details>
      )}
      {error && (
        <p role="alert" className="text-sm text-[var(--color-danger)]">
          {error}
        </p>
      )}
      {result && (
        <div role="status" className="rounded-md bg-[var(--color-muted)] p-3 text-sm">
          <strong>{t("src_result")}:</strong> {formatNumber(locale, result.accepted)}{" "}
          {t("src_accepted")}, {formatNumber(locale, result.duplicates)} {t("src_duplicates")},{" "}
          {formatNumber(locale, result.rejected)} {t("src_rejected")}
          {result.errors.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-xs">
              {result.errors.slice(0, 5).map((e) => (
                <li key={e.row}>
                  #{e.row}: {e.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Card>
  );
}
