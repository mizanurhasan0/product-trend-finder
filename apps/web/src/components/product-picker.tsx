"use client";

import { cn } from "@gpi/ui";
import { Search, X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useProduct, useProducts } from "@/lib/hooks";
import { useI18n } from "@/lib/i18n";
import { inputClass } from "./ui";
import { useDismiss } from "./use-dismiss";

/** Accessible combobox that searches products in English or Bengali. */
export function ProductPicker({
  value,
  onChange,
  label,
  className,
}: {
  value: string | undefined;
  onChange: (id: string | undefined) => void;
  label?: string;
  className?: string;
}) {
  const { t, locale } = useI18n();
  const id = useId();
  const [text, setText] = useState("");
  const [debounced, setDebounced] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  useEffect(() => {
    const h = setTimeout(() => setDebounced(text.trim()), 250);
    return () => clearTimeout(h);
  }, [text]);
  const results = useProducts({ q: debounced || undefined, sort: "opportunity", page: 1 }, 8);
  const selected = useProduct(value);
  const items = results.data?.items ?? [];
  const name = (p: { canonicalName: string; nameBn: string | null }) =>
    locale === "bn" && p.nameBn ? p.nameBn : p.canonicalName;

  const choose = (pid: string) => {
    onChange(pid);
    setText("");
    setOpen(false);
  };

  if (value && selected.data)
    return (
      <div className={cn("space-y-1 text-sm", className)}>
        <span className="font-medium">{label ?? t("product")}</span>
        <div className="flex h-10 items-center justify-between gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] px-3">
          <span className="truncate font-medium">{name(selected.data.product)}</span>
          <button
            type="button"
            onClick={() => onChange(undefined)}
            className="rounded p-1 text-[var(--color-muted-foreground)] hover:bg-[var(--color-muted)]"
            aria-label={`${t("chooseProduct")}`}
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      </div>
    );

  return (
    <div className={cn("relative space-y-1 text-sm", className)} ref={ref}>
      <label htmlFor={id} className="font-medium">
        {label ?? t("product")}
      </label>
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--color-muted-foreground)]"
          aria-hidden
        />
        <input
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={open && items[active] ? `${id}-${items[active]!.id}` : undefined}
          autoComplete="off"
          className={cn(inputClass, "pl-9")}
          placeholder={t("searchProduct")}
          value={text}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
              setActive((a) => Math.min(a + 1, items.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === "Enter" && open && items[active]) {
              e.preventDefault();
              choose(items[active]!.id);
            }
          }}
        />
      </div>
      {open && (
        <ul
          id={`${id}-list`}
          role="listbox"
          className="absolute z-40 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] py-1 shadow-lg"
        >
          {results.isPending && (
            <li className="px-3 py-2 text-[var(--color-muted-foreground)]">{t("loading")}</li>
          )}
          {!results.isPending && items.length === 0 && (
            <li className="px-3 py-2 text-[var(--color-muted-foreground)]">{t("noMatches")}</li>
          )}
          {items.map((p, i) => (
            <li
              key={p.id}
              id={`${id}-${p.id}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(p.id);
              }}
              onMouseEnter={() => setActive(i)}
              className={cn("cursor-pointer px-3 py-2", i === active && "bg-[var(--color-muted)]")}
            >
              <span className="block truncate">{name(p)}</span>
              {p.brand && (
                <span className="block text-xs text-[var(--color-muted-foreground)]">
                  {p.brand}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
