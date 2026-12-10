"use client";

import { ApiError } from "@gpi/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { useEffect, useState, type ReactNode } from "react";
import { useLocaleStore } from "@/lib/i18n";

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            // Client errors (403, 404, 400…) never fix themselves: show them at once. Retry others once.
            retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 1,
            refetchOnWindowFocus: false,
          },
        },
      }),
  );
  const locale = useLocaleStore((s) => s.locale);
  // Read the saved language after hydration so server and client markup match on first paint.
  useEffect(() => {
    void useLocaleStore.persist.rehydrate();
  }, []);
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </ThemeProvider>
  );
}
