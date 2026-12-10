"use client";

import { ApiError } from "@gpi/api-client";
import { cn } from "@gpi/ui";
import { useEffect, useState } from "react";
import { QueryError } from "@/components/admin-guard";
import {
  Card,
  ErrorState,
  PageHeader,
  Pager,
  SectionTitle,
  Skeleton,
  TableWrap,
  buttonClass,
  inputClass,
  tdClass,
  thClass,
} from "@/components/ui";
import { useAdminRoles, useAdminUsers, useMe, useUpdateUser } from "@/lib/hooks";
import { formatDate, useI18n } from "@/lib/i18n";

const ROLES = ["admin", "analyst", "user"] as const;

export default function AdminUsersPage() {
  const { t, locale } = useI18n();
  const me = useMe();
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<string | undefined>();
  const [page, setPage] = useState(1);
  useEffect(() => {
    const h = setTimeout(() => {
      setQ(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(h);
  }, [search]);
  const users = useAdminUsers(q, status, page);
  const roles = useAdminRoles();
  const update = useUpdateUser();
  const canRoles = me.data?.permissions.includes("roles:manage");
  if (users.error instanceof ApiError && users.error.status === 403)
    return <QueryError error={users.error} />;
  const canManage = me.data?.permissions.includes("users:manage");

  return (
    <div className="space-y-6">
      <PageHeader title={t("nav_users")} />
      <Card>
        <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_12rem]">
          <label className="space-y-1 text-sm">
            <span className="sr-only">{t("admin_searchUsers")}</span>
            <input
              type="search"
              className={inputClass}
              placeholder={t("admin_searchUsers")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <label className="space-y-1 text-sm">
            <span className="sr-only">{t("status")}</span>
            <select
              className={inputClass}
              value={status ?? ""}
              onChange={(e) => {
                setStatus(e.target.value || undefined);
                setPage(1);
              }}
            >
              <option value="">{t("admin_all")}</option>
              <option value="active">{t("alerts_active")}</option>
              <option value="suspended">{t("admin_suspended")}</option>
            </select>
          </label>
        </div>
        {users.isError && <QueryError error={users.error} onRetry={() => void users.refetch()} />}
        {users.isPending && <Skeleton className="h-64" />}
        {update.isError && <ErrorState error={update.error} />}
        {users.data && (
          <>
            <TableWrap label={t("nav_users")}>
              <thead>
                <tr>
                  <th className={thClass}>{t("name")}</th>
                  <th className={thClass}>{t("roles")}</th>
                  <th className={thClass}>{t("status")}</th>
                  <th className={thClass}>{t("admin_lastLogin")}</th>
                  {canManage && <th className={thClass}>{t("actions")}</th>}
                </tr>
              </thead>
              <tbody>
                {users.data.items.map((u) => {
                  const self = u.id === me.data?.id;
                  return (
                    <tr key={u.id}>
                      <td className={tdClass}>
                        <p className="font-medium">{u.name}</p>
                        <p className="text-xs text-[var(--color-muted-foreground)]">{u.email}</p>
                      </td>
                      <td className={tdClass}>
                        {canRoles && !self ? (
                          <select
                            aria-label={`${t("roles")}: ${u.email}`}
                            className={cn(inputClass, "h-8 w-32 py-0")}
                            value={u.roles[0] ?? "user"}
                            disabled={update.isPending}
                            onChange={(e) => update.mutate({ id: u.id, roles: [e.target.value] })}
                          >
                            {ROLES.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>
                        ) : (
                          u.roles.join(", ")
                        )}
                      </td>
                      <td className={tdClass}>
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-xs font-medium",
                            u.status === "active"
                              ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                              : "bg-rose-500/10 text-rose-700 dark:text-rose-300",
                          )}
                        >
                          {u.status === "active" ? t("alerts_active") : t("admin_suspended")}
                        </span>
                      </td>
                      <td className={`${tdClass} whitespace-nowrap`}>
                        {u.lastLoginAt ? formatDate(locale, u.lastLoginAt) : t("never")}
                      </td>
                      {canManage && (
                        <td className={tdClass}>
                          {!self &&
                            (u.status === "active" ? (
                              <button
                                type="button"
                                className={buttonClass.danger}
                                disabled={update.isPending}
                                onClick={() =>
                                  window.confirm(t("admin_suspendConfirm")) &&
                                  update.mutate({ id: u.id, status: "suspended" })
                                }
                              >
                                {t("admin_suspend")}
                              </button>
                            ) : (
                              <button
                                type="button"
                                className={buttonClass.secondary}
                                disabled={update.isPending}
                                onClick={() => update.mutate({ id: u.id, status: "active" })}
                              >
                                {t("admin_activate")}
                              </button>
                            ))}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
            <Pager page={page} totalPages={users.data.meta.totalPages} onChange={setPage} />
          </>
        )}
      </Card>
      <Card>
        <SectionTitle>{t("admin_rolesPerms")}</SectionTitle>
        {roles.isPending && <Skeleton className="h-24" />}
        <div className="grid gap-4 md:grid-cols-3">
          {roles.data?.map((r) => (
            <div key={r.name} className="rounded-lg border border-[var(--color-border)] p-4">
              <p className="font-medium">
                {r.name}{" "}
                <span className="text-xs font-normal text-[var(--color-muted-foreground)]">
                  · {r.users} {t("admin_members")}
                </span>
              </p>
              <p className="mt-0.5 text-xs text-[var(--color-muted-foreground)]">{r.description}</p>
              <div className="mt-2 flex flex-wrap gap-1">
                {r.permissions.map((p) => (
                  <code
                    key={p}
                    className="rounded bg-[var(--color-muted)] px-1.5 py-0.5 text-[11px]"
                  >
                    {p}
                  </code>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
