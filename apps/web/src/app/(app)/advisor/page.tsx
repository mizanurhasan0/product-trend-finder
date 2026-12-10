"use client";

import { Plus, Send, Trash2 } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { AnswerView } from "@/components/ai/answer";
import { Card, EmptyState, ErrorState, PageHeader, Skeleton } from "@/components/ui";
import {
  useAiStatus,
  useAsk,
  useConversation,
  useConversations,
  useDeleteConversation,
} from "@/lib/hooks";
import { formatDate, useI18n } from "@/lib/i18n";
import type { AssistantMessage } from "@/lib/types";

/** Example questions from the product brief (Bengali and English). */
const EXAMPLES = [
  "বাংলাদেশের বর্তমানে কোন Product Trending?",
  "কোন Product-এর Demand বাড়ছে?",
  "কম Competition-এর Product কী কী?",
  "৫০,০০০ টাকা Budget-এ কোন Business শুরু করা যায়?",
  "Which products show growing demand?",
  "What are the risks of selling power banks?",
];

export default function AdvisorPage() {
  const { t, locale } = useI18n();
  const status = useAiStatus();
  const list = useConversations();
  const [activeId, setActiveId] = useState<string | undefined>();
  const conversation = useConversation(activeId);
  const ask = useAsk();
  const del = useDeleteConversation();
  const [question, setQuestion] = useState("");
  const [pendingQ, setPendingQ] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const submit = (q: string) => {
    const text = q.trim();
    if (text.length < 3 || ask.isPending) return;
    setPendingQ(text);
    ask.mutate(
      { question: text, conversationId: activeId },
      {
        onSuccess: (res) => {
          setActiveId(res.conversationId);
          setQuestion("");
        },
        onSettled: () => setPendingQ(null),
      },
    );
  };
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    submit(question);
  };

  if (status.isPending) return <Skeleton className="h-96" />;
  if (status.isError)
    return <ErrorState error={status.error} onRetry={() => void status.refetch()} />;
  if (!status.data.llm.enabled)
    return (
      <div>
        <PageHeader title={t("ai_title")} subtitle={t("ai_subtitle")} />
        <EmptyState title={t("ai_disabledTitle")} body={t("ai_disabledBody")} />
      </div>
    );

  const messages = activeId ? (conversation.data?.messages ?? []) : [];

  return (
    <div>
      <PageHeader title={t("ai_title")} subtitle={t("ai_subtitle")} />
      <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
        <aside aria-label={t("ai_history")} className="space-y-2">
          <button
            type="button"
            onClick={() => {
              setActiveId(undefined);
              ask.reset();
              inputRef.current?.focus();
            }}
            className="flex w-full items-center gap-2 rounded-md border border-[var(--color-border)] px-3 py-2 text-sm hover:bg-[var(--color-muted)]"
          >
            <Plus className="size-4" aria-hidden /> {t("ai_newChat")}
          </button>
          <p className="px-1 pt-2 text-xs font-semibold uppercase tracking-wide text-[var(--color-muted-foreground)]">
            {t("ai_history")}
          </p>
          {list.isPending && <Skeleton className="h-20" />}
          {list.data?.items.length === 0 && (
            <p className="px-1 text-sm text-[var(--color-muted-foreground)]">{t("ai_noHistory")}</p>
          )}
          <ul className="space-y-1">
            {list.data?.items.map((c) => (
              <li key={c.id} className="group flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setActiveId(c.id)}
                  aria-current={c.id === activeId}
                  className="min-w-0 flex-1 rounded-md px-2 py-1.5 text-left text-sm hover:bg-[var(--color-muted)] aria-[current=true]:bg-[var(--color-muted)]"
                >
                  <span className="block truncate">{c.title}</span>
                  <span className="block text-xs text-[var(--color-muted-foreground)]">
                    {formatDate(locale, c.updatedAt)}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={`${t("ai_delete")}: ${c.title}`}
                  onClick={() =>
                    del.mutate(c.id, {
                      onSuccess: () => c.id === activeId && setActiveId(undefined),
                    })
                  }
                  className="rounded p-1 text-[var(--color-muted-foreground)] opacity-0 hover:text-[var(--color-danger)] focus:opacity-100 group-hover:opacity-100"
                >
                  <Trash2 className="size-4" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </aside>

        <div className="min-w-0 space-y-4">
          {activeId && conversation.isPending && <Skeleton className="h-40" />}
          {conversation.isError && <ErrorState error={conversation.error} />}
          {messages.length === 0 && !pendingQ && (
            <Card>
              <p className="mb-3 text-sm font-medium">{t("ai_examples")}</p>
              <div className="flex flex-wrap gap-2">
                {EXAMPLES.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => submit(q)}
                    className="rounded-full border border-[var(--color-border)] px-3 py-1.5 text-sm hover:bg-[var(--color-muted)]"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </Card>
          )}
          {messages.map((m, i) =>
            m.role === "user" ? (
              <div key={i} className="flex justify-end">
                <p className="max-w-[85%] rounded-xl bg-[var(--color-primary)] px-4 py-2 text-sm text-[var(--color-primary-foreground)]">
                  <span className="sr-only">{t("ai_you")}: </span>
                  {m.content}
                </p>
              </div>
            ) : (
              <Card key={i}>
                <AnswerView m={m as AssistantMessage} onFollowUp={(q) => submit(q)} />
              </Card>
            ),
          )}
          {pendingQ && (
            <>
              <div className="flex justify-end">
                <p className="max-w-[85%] rounded-xl bg-[var(--color-primary)] px-4 py-2 text-sm text-[var(--color-primary-foreground)]">
                  {pendingQ}
                </p>
              </div>
              <Card>
                <p role="status" className="text-sm text-[var(--color-muted-foreground)]">
                  {t("ai_thinking")}
                </p>
                <Skeleton className="mt-3 h-16" />
              </Card>
            </>
          )}
          {ask.isError && <ErrorState error={ask.error} />}

          <form onSubmit={onSubmit} className="flex items-end gap-2">
            <label className="sr-only" htmlFor="ai-question">
              {t("ai_placeholder")}
            </label>
            <textarea
              id="ai-question"
              ref={inputRef}
              rows={2}
              maxLength={2000}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  submit(question);
                }
              }}
              placeholder={t("ai_placeholder")}
              className="min-h-[3rem] flex-1 resize-y rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--color-ring)]"
            />
            <button
              type="submit"
              disabled={ask.isPending || question.trim().length < 3}
              className="inline-flex items-center gap-1.5 rounded-md bg-[var(--color-primary)] px-4 py-2 text-sm font-medium text-[var(--color-primary-foreground)] disabled:opacity-50"
            >
              <Send className="size-4" aria-hidden /> {t("ai_send")}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
