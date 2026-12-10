"use client";

import { ProvenanceBadge } from "@/components/provenance";
import { Pencil, Star, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import {
  Card,
  EmptyState,
  ErrorState,
  PageHeader,
  ScoreBar,
  Skeleton,
  buttonClass,
  inputClass,
} from "@/components/ui";
import { useSaved, useToggleSaved, useUpdateSavedNote } from "@/lib/hooks";
import { formatDate, useI18n } from "@/lib/i18n";
import type { SavedProduct } from "@/lib/types";

function NoteEditor({ item }: { item: SavedProduct }) {
  const { t } = useI18n();
  const update = useUpdateSavedNote();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(item.note ?? "");
  if (!editing)
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        className="inline-flex items-center gap-1 text-left text-sm text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
      >
        <Pencil className="size-3.5 shrink-0" aria-hidden />
        {item.note || t("saved_addNote")}
      </button>
    );
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        update.mutate(
          { id: item.id, note: text.trim() || null },
          { onSuccess: () => setEditing(false) },
        );
      }}
    >
      <label className="sr-only" htmlFor={`note-${item.id}`}>
        {t("saved_note")}
      </label>
      <input
        id={`note-${item.id}`}
        autoFocus
        maxLength={500}
        className={inputClass}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <button type="submit" className={buttonClass.primary} disabled={update.isPending}>
        {t("save")}
      </button>
      <button type="button" className={buttonClass.ghost} onClick={() => setEditing(false)}>
        {t("cancel")}
      </button>
    </form>
  );
}

export default function SavedPage() {
  const { t, locale } = useI18n();
  const q = useSaved();
  const toggle = useToggleSaved();
  return (
    <div className="space-y-4">
      <PageHeader title={t("saved_title")} subtitle={t("saved_subtitle")} />
      {q.isError && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
      {q.isPending && <Skeleton className="h-64" />}
      {q.data?.items.length === 0 && (
        <EmptyState title={t("saved_empty")} body={t("saved_emptyBody")}>
          <Link href="/products" className={buttonClass.secondary}>
            <Star className="size-4" aria-hidden /> {t("nav_products")}
          </Link>
        </EmptyState>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {q.data?.items.map((s) => (
          <Card key={s.id} className="flex flex-col gap-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <Link href={`/products/${s.productId}`} className="font-semibold hover:underline">
                  {locale === "bn" && s.product.nameBn ? s.product.nameBn : s.product.name}
                </Link>
                <p className="text-xs text-[var(--color-muted-foreground)]">
                  {s.product.category ? `${s.product.category} · ` : ""}
                  {t("saved_at")} {formatDate(locale, s.savedAt)}
                </p>
              </div>
              <button
                type="button"
                className={buttonClass.ghost}
                aria-label={`${t("saved_remove")}: ${s.product.name}`}
                onClick={() => toggle.mutate({ productId: s.productId, saved: true })}
              >
                <X className="size-4" aria-hidden />
              </button>
            </div>
            {s.score ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <ScoreBar label={t("opportunity")} value={s.score.opportunity} />
                <ScoreBar label={t("demand")} value={s.score.demand} />
                <ScoreBar label={t("growth")} value={s.score.growth} />
                <ScoreBar label={t("competition")} value={s.score.competition} inverse />
              </div>
            ) : (
              <div className="flex items-center gap-2 text-sm text-[var(--color-muted-foreground)]">
                <ProvenanceBadge provenance="missing" /> {t("notAnalysed")}
              </div>
            )}
            <NoteEditor item={s} />
          </Card>
        ))}
      </div>
    </div>
  );
}
