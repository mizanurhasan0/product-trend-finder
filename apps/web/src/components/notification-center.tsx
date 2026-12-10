"use client";

import { cn } from "@gpi/ui";
import { Bell, CheckCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import { useMarkRead, useNotifications } from "@/lib/hooks";
import { formatDate, formatNumber, useI18n } from "@/lib/i18n";
import { useDismiss } from "./use-dismiss";

export function NotificationCenter() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  const q = useNotifications();
  const mark = useMarkRead();
  const unread = q.data?.unread ?? 0;

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        aria-label={`${t("notifications")}${unread ? ` (${unread})` : ""}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((o) => !o)}
        className="relative grid size-9 place-items-center rounded-md hover:bg-[var(--color-muted)] focus-visible:ring-2 focus-visible:ring-[var(--color-ring)] outline-none"
      >
        <Bell className="size-[18px]" aria-hidden />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 grid min-w-[1.1rem] place-items-center rounded-full bg-[var(--color-danger)] px-1 text-[10px] font-semibold leading-[1.1rem] text-white">
            {unread > 99 ? "99+" : formatNumber(locale, unread)}
          </span>
        )}
      </button>
      {open && (
        <div
          role="dialog"
          aria-label={t("notifications")}
          className="absolute right-0 z-50 mt-2 w-[min(22rem,calc(100vw-1.5rem))] overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] shadow-lg"
        >
          <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-2.5">
            <p className="text-sm font-semibold">{t("notifications")}</p>
            {unread > 0 && (
              <button
                type="button"
                onClick={() => mark.mutate("all")}
                className="inline-flex items-center gap-1 text-xs text-[var(--color-primary)] hover:underline"
              >
                <CheckCheck className="size-3.5" aria-hidden /> {t("markAllRead")}
              </button>
            )}
          </div>
          <ul className="max-h-96 divide-y divide-[var(--color-border)] overflow-y-auto">
            {q.data?.items.length === 0 && (
              <li className="px-4 py-6 text-center text-sm text-[var(--color-muted-foreground)]">
                {t("noNotifications")}
              </li>
            )}
            {q.data?.items.map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => {
                    if (!n.readAt) mark.mutate(n.id);
                    const pid = n.data.productId;
                    if (typeof pid === "string") {
                      setOpen(false);
                      router.push(`/products/${pid}`);
                    }
                  }}
                  className={cn(
                    "block w-full px-4 py-3 text-left text-sm hover:bg-[var(--color-muted)]",
                    !n.readAt && "bg-[var(--color-primary)]/5",
                  )}
                >
                  <span className="flex items-start gap-2">
                    {!n.readAt && (
                      <span
                        className="mt-1.5 size-2 shrink-0 rounded-full bg-[var(--color-primary)]"
                        aria-hidden
                      />
                    )}
                    <span className="min-w-0">
                      <span className="block font-medium">{n.title}</span>
                      <span className="mt-0.5 block text-[var(--color-muted-foreground)]">
                        {n.body}
                      </span>
                      <span className="mt-1 block text-xs text-[var(--color-muted-foreground)]">
                        {formatDate(locale, n.createdAt)}
                      </span>
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
