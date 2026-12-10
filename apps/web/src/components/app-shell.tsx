"use client";

import type { Permission } from "@gpi/shared-types";
import { cn } from "@gpi/ui";
import {
  Activity,
  Bell,
  BrainCircuit,
  Calculator,
  ChevronsLeft,
  ChevronsRight,
  ClipboardList,
  Database,
  FileText,
  Flame,
  Gauge,
  Layers,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  Moon,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Star,
  Sun,
  Swords,
  Tag,
  TrendingUp,
  Users,
  X,
  type LucideIcon,
  FlaskConical,
} from "lucide-react";
import { useTheme } from "next-themes";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useCountries, useCountryStore, useDataStatus, useLogout, useMe } from "@/lib/hooks";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { NotificationCenter } from "./notification-center";
import { Skeleton } from "./ui";
import { useDismiss } from "./use-dismiss";

interface NavItem {
  href: string;
  key: MessageKey;
  icon: LucideIcon;
  /** Also active for these query strings (e.g. /trends?status=emerging). */
  query?: string;
  permission?: Permission;
}
interface NavGroup {
  key?: MessageKey;
  items: NavItem[];
}

const NAV: NavGroup[] = [
  { items: [{ href: "/dashboard", key: "nav_overview", icon: LayoutDashboard }] },
  {
    key: "nav_groupResearch",
    items: [
      // Trending *products* (product cards), not the keyword list.
      { href: "/products", key: "nav_trending", icon: Flame, query: "trend=rising" },
      { href: "/trends", key: "nav_emerging", icon: TrendingUp, query: "status=emerging" },
      { href: "/niches", key: "nav_niches", icon: Layers },
      { href: "/products", key: "nav_products", icon: Search },
    ],
  },
  {
    key: "nav_groupAnalysis",
    items: [
      { href: "/competitors", key: "nav_competitors", icon: Swords },
      { href: "/pricing", key: "nav_pricing", icon: Tag },
      { href: "/profit", key: "nav_profit", icon: Calculator },
    ],
  },
  {
    key: "nav_groupAi",
    items: [
      { href: "/advisor", key: "nav_advisor", icon: Sparkles },
      { href: "/reports", key: "nav_reports", icon: FileText },
    ],
  },
  {
    key: "nav_groupMine",
    items: [
      { href: "/saved", key: "nav_saved", icon: Star },
      { href: "/alerts", key: "nav_alerts", icon: Bell },
      { href: "/settings", key: "nav_settings", icon: Settings },
    ],
  },
  {
    key: "nav_groupAdmin",
    items: [
      { href: "/admin", key: "nav_adminOverview", icon: ShieldCheck, permission: "system:read" },
      { href: "/admin/users", key: "nav_users", icon: Users, permission: "users:read" },
      { href: "/sources", key: "nav_sources", icon: Database, permission: "sources:read" },
      { href: "/admin/jobs", key: "nav_jobs", icon: ListChecks, permission: "jobs:read" },
      { href: "/admin/ai", key: "nav_aiModels", icon: BrainCircuit, permission: "ai:manage" },
      { href: "/admin/scoring", key: "nav_scoring", icon: Gauge, permission: "scoring:manage" },
      {
        href: "/admin/monitoring",
        key: "nav_monitoring",
        icon: Activity,
        permission: "system:read",
      },
      { href: "/admin/audit", key: "nav_audit", icon: ClipboardList, permission: "audit:read" },
    ],
  },
];

const useSidebar = create<{ collapsed: boolean; toggle: () => void }>()(
  persist(
    (set) => ({ collapsed: false, toggle: () => set((s) => ({ collapsed: !s.collapsed })) }),
    {
      name: "gpi-sidebar",
      skipHydration: true,
    },
  ),
);

function NavLinks({
  permissions,
  collapsed,
  onNavigate,
}: {
  permissions: string[];
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const { t } = useI18n();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const isActive = (i: NavItem) => {
    if (i.query) return pathname === i.href && search === i.query;
    if (i.href === "/trends")
      return (
        pathname === "/trends" &&
        !search.includes("status=trending") &&
        !search.includes("status=emerging")
      );
    if (i.href === "/products" && pathname === "/products") return search !== "trend=rising";
    if (i.href === "/admin") return pathname === "/admin";
    return pathname === i.href || pathname.startsWith(`${i.href}/`);
  };
  return (
    <nav aria-label="Main" className="space-y-4 px-3 pb-6">
      {NAV.map((g, gi) => {
        const items = g.items.filter((i) => !i.permission || permissions.includes(i.permission));
        if (!items.length) return null;
        return (
          <div key={gi}>
            {g.key && !collapsed && (
              <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">
                {t(g.key)}
              </p>
            )}
            {g.key && collapsed && (
              <div className="mx-3 mb-2 border-t border-[var(--color-border)]" aria-hidden />
            )}
            <ul className="space-y-0.5">
              {items.map((i) => {
                const active = isActive(i);
                const Icon = i.icon;
                return (
                  <li key={`${i.href}?${i.query ?? ""}`}>
                    <Link
                      href={i.query ? `${i.href}?${i.query}` : i.href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      title={collapsed ? t(i.key) : undefined}
                      className={cn(
                        "flex items-center gap-3 rounded-lg px-3 py-2 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[var(--color-ring)]",
                        collapsed && "justify-center px-0",
                        active
                          ? "bg-[var(--color-primary)]/10 font-medium text-[var(--color-primary)]"
                          : "text-[var(--color-muted-foreground)] hover:bg-[var(--color-muted)] hover:text-[var(--color-foreground)]",
                      )}
                    >
                      <Icon className="size-[18px] shrink-0" aria-hidden />
                      <span className={cn("truncate", collapsed && "sr-only")}>{t(i.key)}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

function Brand({ collapsed }: { collapsed: boolean }) {
  const { t } = useI18n();
  return (
    <Link
      href="/dashboard"
      className={cn("flex items-center gap-2.5 px-5 py-4", collapsed && "justify-center px-0")}
    >
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-[var(--color-primary)] text-sm font-bold text-[var(--color-primary-foreground)]">
        G
      </span>
      {!collapsed && <span className="text-sm font-semibold leading-tight">{t("appName")}</span>}
    </Link>
  );
}

function GlobalSearch({ className }: { className?: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const [q, setQ] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const v = q.trim();
    router.push(v ? `/products?q=${encodeURIComponent(v)}` : "/products");
  };
  return (
    <form role="search" onSubmit={submit} className={cn("relative", className)}>
      <Search
        className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--color-muted-foreground)]"
        aria-hidden
      />
      <label htmlFor="global-search" className="sr-only">
        {t("globalSearch")}
      </label>
      <input
        id="global-search"
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={t("globalSearch")}
        className="h-9 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] pl-9 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ring)]"
      />
    </form>
  );
}

function CountrySelect() {
  const { t } = useI18n();
  const countries = useCountries();
  const { country, setCountry } = useCountryStore();
  const enabled = (countries.data ?? []).filter((c) => c.enabled);
  const current = enabled.find((c) => c.code === country) ?? enabled[0];
  if (!current) return null;
  return (
    <label className="flex w-full items-center gap-1.5 text-sm md:w-auto">
      <span className="sr-only">{t("market")}</span>
      <select
        value={current.code}
        onChange={(e) => setCountry(e.target.value)}
        className="h-9 w-full rounded-lg md:w-auto border border-[var(--color-border)] bg-[var(--color-background)] px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ring)]"
        title={t("market")}
      >
        {enabled.map((c) => (
          <option key={c.code} value={c.code}>
            {c.name} · {c.currencySymbol} {c.currencyCode}
          </option>
        ))}
      </select>
    </label>
  );
}

function ProfileMenu({ name, email, roles }: { name: string; email: string; roles: string[] }) {
  const { t } = useI18n();
  const router = useRouter();
  const logout = useLogout();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  const initials = name
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        aria-label={t("profile")}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((o) => !o)}
        className="grid size-9 place-items-center rounded-full bg-[var(--color-primary)]/15 text-xs font-semibold text-[var(--color-primary)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ring)]"
      >
        {initials || "?"}
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 z-50 mt-2 w-64 overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] shadow-lg"
        >
          <div className="border-b border-[var(--color-border)] px-4 py-3">
            <p className="truncate text-sm font-medium">{name}</p>
            <p className="truncate text-xs text-[var(--color-muted-foreground)]">{email}</p>
            <p className="mt-1 text-xs text-[var(--color-muted-foreground)]">
              {t("roles")}: {roles.join(", ")}
            </p>
          </div>
          <Link
            role="menuitem"
            href="/settings"
            onClick={close}
            className="flex items-center gap-2 px-4 py-2.5 text-sm hover:bg-[var(--color-muted)]"
          >
            <Settings className="size-4" aria-hidden /> {t("nav_settings")}
          </Link>
          <button
            role="menuitem"
            type="button"
            onClick={() => logout.mutate(undefined, { onSettled: () => router.replace("/login") })}
            className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm hover:bg-[var(--color-muted)]"
          >
            <LogOut className="size-4" aria-hidden /> {t("signOut")}
          </button>
        </div>
      )}
    </div>
  );
}

function DemoBanner() {
  const { t } = useI18n();
  const status = useDataStatus();
  if (!status.data?.demoData) return null;
  return (
    <div
      role="status"
      className="flex items-start gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-sm text-amber-900 sm:px-6 dark:text-amber-200"
    >
      <FlaskConical className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{t("demo_banner")}</span>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { t, locale, setLocale } = useI18n();
  const { resolvedTheme, setTheme } = useTheme();
  const router = useRouter();
  const pathname = usePathname();
  const me = useMe();
  const { collapsed, toggle } = useSidebar();
  const [drawer, setDrawer] = useState(false);

  useEffect(() => {
    void useSidebar.persist.rehydrate();
    void useCountryStore.persist.rehydrate();
  }, []);
  useEffect(() => {
    if (me.isError) router.replace("/login");
  }, [me.isError, router]);
  // Close the mobile drawer on navigation (state adjusted during render, not in an effect).
  const [navPath, setNavPath] = useState(pathname);
  if (navPath !== pathname) {
    setNavPath(pathname);
    setDrawer(false);
  }
  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setDrawer(false);
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [drawer]);

  if (me.isPending || me.isError) {
    return (
      <div className="mx-auto max-w-6xl space-y-4 p-8" aria-busy>
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  const permissions = me.data.permissions;
  const iconBtn =
    "grid size-9 place-items-center rounded-md hover:bg-[var(--color-muted)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ring)]";

  return (
    <div className="min-h-screen">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-md focus:bg-[var(--color-card)] focus:px-3 focus:py-2 focus:shadow"
      >
        Skip to content
      </a>
      {/* Desktop sidebar */}
      <aside
        data-print="hide"
        className={cn(
          "fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-[var(--color-border)] bg-[var(--color-card)] transition-[width] duration-200 lg:flex",
          collapsed ? "w-[4.5rem]" : "w-64",
        )}
      >
        <Brand collapsed={collapsed} />
        <div className="min-h-0 flex-1 overflow-y-auto">
          <Suspense>
            <NavLinks permissions={permissions} collapsed={collapsed} />
          </Suspense>
        </div>
        <button
          type="button"
          onClick={toggle}
          className="flex items-center gap-2 border-t border-[var(--color-border)] px-5 py-3 text-sm text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
          aria-label={collapsed ? t("nav_expand") : t("nav_collapse")}
        >
          {collapsed ? (
            <ChevronsRight className="mx-auto size-4" aria-hidden />
          ) : (
            <ChevronsLeft className="size-4" aria-hidden />
          )}
          {!collapsed && t("nav_collapse")}
        </button>
      </aside>

      {/* Mobile drawer */}
      {drawer && (
        <div
          className="fixed inset-0 z-50 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu"
        >
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => setDrawer(false)}
            aria-hidden
          />
          <div className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-[var(--color-card)] shadow-xl">
            <div className="flex items-center justify-between pr-3">
              <Brand collapsed={false} />
              <button
                type="button"
                className={iconBtn}
                onClick={() => setDrawer(false)}
                aria-label={t("nav_closeMenu")}
              >
                <X className="size-5" aria-hidden />
              </button>
            </div>
            <div className="space-y-2 px-3 pb-3 md:hidden">
              <div className="sm:hidden">
                <GlobalSearch />
              </div>
              <CountrySelect />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <Suspense>
                <NavLinks
                  permissions={permissions}
                  collapsed={false}
                  onNavigate={() => setDrawer(false)}
                />
              </Suspense>
            </div>
          </div>
        </div>
      )}

      <div
        className={cn(
          "transition-[padding] duration-200",
          collapsed ? "lg:pl-[4.5rem]" : "lg:pl-64",
        )}
      >
        <header
          data-print="hide"
          className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-[var(--color-border)] bg-[var(--color-card)]/90 px-3 backdrop-blur sm:px-5"
        >
          <button
            type="button"
            className={cn(iconBtn, "lg:hidden")}
            onClick={() => setDrawer(true)}
            aria-label={t("nav_openMenu")}
          >
            <Menu className="size-5" aria-hidden />
          </button>
          <GlobalSearch className="hidden max-w-md flex-1 sm:block" />
          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            <div className="hidden md:block">
              <CountrySelect />
            </div>
            <button
              type="button"
              className="h-9 rounded-md px-2 text-sm font-medium hover:bg-[var(--color-muted)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ring)]"
              onClick={() => setLocale(locale === "en" ? "bn" : "en")}
              aria-label={t("language")}
            >
              {locale === "en" ? "বাংলা" : "EN"}
            </button>
            <button
              type="button"
              className={iconBtn}
              onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
              aria-label={t("theme")}
            >
              {resolvedTheme === "dark" ? (
                <Sun className="size-[18px]" aria-hidden />
              ) : (
                <Moon className="size-[18px]" aria-hidden />
              )}
            </button>
            <NotificationCenter />
            <ProfileMenu name={me.data.name} email={me.data.email} roles={me.data.roles} />
          </div>
        </header>
        <DemoBanner />
        <main id="main" className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
