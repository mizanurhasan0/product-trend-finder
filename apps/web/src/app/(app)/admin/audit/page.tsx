"use client";

import { useEffect, useState } from "react";
import { QueryError } from "@/components/admin-guard";
import {
  Card,
  EmptyState,
  PageHeader,
  Pager,
  Skeleton,
  TableWrap,
  inputClass,
  tdClass,
  thClass,
} from "@/components/ui";
import { useAuditLogs } from "@/lib/hooks";
import { useI18n } from "@/lib/i18n";

export default function AuditPage() {
  const { t, locale } = useI18n();
  const [text, setText] = useState("");
  const [action, setAction] = useState("");
  const [page, setPage] = useState(1);
  useEffect(() => {
    const h = setTimeout(() => {
      setAction(text.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(h);
  }, [text]);
  const q = useAuditLogs(action, page);
  const time = (iso: string) =>
    new Intl.DateTimeFormat(locale === "bn" ? "bn-BD" : "en-GB", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));
  return (
    <div className="space-y-4">
      <PageHeader title={t("nav_audit")} subtitle={t("admin_auditSubtitle")} />
      <label className="block max-w-sm text-sm">
        <span className="sr-only">{t("admin_filterAction")}</span>
        <input
          type="search"
          className={inputClass}
          placeholder={t("admin_filterAction")}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      {q.isError && <QueryError error={q.error} onRetry={() => void q.refetch()} />}
      {q.isPending && <Skeleton className="h-64" />}
      {q.data?.items.length === 0 && <EmptyState title={t("admin_noAudit")} />}
      {!!q.data?.items.length && (
        <Card>
          <TableWrap label={t("nav_audit")}>
            <thead>
              <tr>
                <th className={thClass}>{t("admin_time")}</th>
                <th className={thClass}>{t("admin_action")}</th>
                <th className={thClass}>{t("admin_user")}</th>
                <th className={thClass}>{t("admin_entity")}</th>
                <th className={thClass}>IP</th>
              </tr>
            </thead>
            <tbody>
              {q.data.items.map((a) => (
                <tr key={a.id}>
                  <td className={`${tdClass} whitespace-nowrap`}>{time(a.createdAt)}</td>
                  <td className={`${tdClass} font-mono text-xs`}>{a.action}</td>
                  <td className={tdClass}>{a.email ?? "—"}</td>
                  <td className={`${tdClass} text-xs`}>
                    {a.entityType
                      ? `${a.entityType}${a.entityId ? `:${a.entityId.slice(0, 8)}` : ""}`
                      : "—"}
                  </td>
                  <td className={`${tdClass} font-mono text-xs`}>{a.ip ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
          <Pager page={page} totalPages={q.data.meta.totalPages} onChange={setPage} />
        </Card>
      )}
    </div>
  );
}
