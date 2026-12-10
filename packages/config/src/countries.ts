import type { Locale } from "./locales.js";

/**
 * Country configuration is data, not code. Adding a market means adding an entry here (and
 * seeding the `countries` table in Phase 2); core modules never branch on country codes.
 */
export interface CountryConfig {
  code: string; // ISO 3166-1 alpha-2
  name: string;
  currency: { code: string; symbol: string; locale: string };
  locales: readonly Locale[];
  defaultLocale: Locale;
  timezone: string;
  enabled: boolean;
}

export const COUNTRIES: readonly CountryConfig[] = [
  {
    code: "BD",
    name: "Bangladesh",
    currency: { code: "BDT", symbol: "৳", locale: "bn-BD" },
    locales: ["en", "bn"],
    defaultLocale: "en",
    timezone: "Asia/Dhaka",
    enabled: true,
  },
];

export const DEFAULT_COUNTRY_CODE = "BD";

export function getCountry(code: string): CountryConfig | undefined {
  return COUNTRIES.find((c) => c.code === code.toUpperCase());
}
