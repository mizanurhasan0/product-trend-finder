"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";

/** A string kept in the URL query (shareable deep links such as /competitors?product=…). */
export function useParamState(key: string): [string | undefined, (v: string | undefined) => void] {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const value = params.get(key) ?? undefined;
  const set = useCallback(
    (v: string | undefined) => {
      const next = new URLSearchParams(params.toString());
      if (v) next.set(key, v);
      else next.delete(key);
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [params, router, pathname, key],
  );
  return [value, set];
}
