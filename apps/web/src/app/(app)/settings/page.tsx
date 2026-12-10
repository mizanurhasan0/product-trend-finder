"use client";

import { cn } from "@gpi/ui";
import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";
import { Card, PageHeader, SectionTitle, inputClass } from "@/components/ui";
import { useCountries, useCountryStore, useMe } from "@/lib/hooks";
import { useI18n } from "@/lib/i18n";

const noop = () => () => {};

export default function SettingsPage() {
  const { t, locale, setLocale } = useI18n();
  const me = useMe();
  const { theme, setTheme } = useTheme();
  const countries = useCountries();
  const { country, setCountry } = useCountryStore();
  // false during SSR/hydration (theme is unknown there), true afterwards.
  const mounted = useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
  const enabled = (countries.data ?? []).filter((c) => c.enabled);
  const seg = (active: boolean) =>
    cn(
      "rounded-md px-3 py-1.5 text-sm",
      active
        ? "bg-[var(--color-card)] font-medium shadow-sm"
        : "text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]",
    );

  return (
    <div className="space-y-6">
      <PageHeader title={t("settings_title")} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <SectionTitle>{t("settings_account")}</SectionTitle>
          {me.data && (
            <dl className="space-y-3 text-sm">
              <div>
                <dt className="text-[var(--color-muted-foreground)]">{t("name")}</dt>
                <dd className="font-medium">{me.data.name}</dd>
              </div>
              <div>
                <dt className="text-[var(--color-muted-foreground)]">{t("email")}</dt>
                <dd className="font-medium">{me.data.email}</dd>
              </div>
              <div>
                <dt className="text-[var(--color-muted-foreground)]">{t("roles")}</dt>
                <dd className="font-medium">{me.data.roles.join(", ")}</dd>
              </div>
              {me.data.permissions.length > 0 && (
                <div>
                  <dt className="text-[var(--color-muted-foreground)]">
                    {t("settings_permissions")}
                  </dt>
                  <dd className="mt-1 flex flex-wrap gap-1">
                    {me.data.permissions.map((p) => (
                      <code
                        key={p}
                        className="rounded bg-[var(--color-muted)] px-1.5 py-0.5 text-xs"
                      >
                        {p}
                      </code>
                    ))}
                  </dd>
                </div>
              )}
            </dl>
          )}
        </Card>
        <Card>
          <SectionTitle>{t("settings_preferences")}</SectionTitle>
          <div className="space-y-5 text-sm">
            <div>
              <p className="mb-2 font-medium">{t("language")}</p>
              <div
                className="inline-flex rounded-lg bg-[var(--color-muted)] p-1"
                role="group"
                aria-label={t("language")}
              >
                <button
                  type="button"
                  aria-pressed={locale === "en"}
                  className={seg(locale === "en")}
                  onClick={() => setLocale("en")}
                >
                  English
                </button>
                <button
                  type="button"
                  aria-pressed={locale === "bn"}
                  className={seg(locale === "bn")}
                  onClick={() => setLocale("bn")}
                >
                  বাংলা
                </button>
              </div>
            </div>
            <div>
              <p className="mb-2 font-medium">{t("theme")}</p>
              {mounted && (
                <div
                  className="inline-flex rounded-lg bg-[var(--color-muted)] p-1"
                  role="group"
                  aria-label={t("theme")}
                >
                  {(["light", "dark", "system"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={theme === m}
                      className={seg(theme === m)}
                      onClick={() => setTheme(m)}
                    >
                      {t(`theme_${m}`)}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <label className="block max-w-xs space-y-1">
              <span className="font-medium">{t("settings_defaultCountry")}</span>
              <select
                className={inputClass}
                value={country ?? enabled[0]?.code ?? ""}
                onChange={(e) => setCountry(e.target.value)}
              >
                {enabled.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name} · {c.currencySymbol} {c.currencyCode}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </Card>
      </div>
    </div>
  );
}
