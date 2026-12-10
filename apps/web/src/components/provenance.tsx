"use client";

import type { DataProvenance } from "@gpi/shared-types";
import { ProvenanceBadge as BaseBadge } from "@gpi/ui";
import { useDataStatus } from "@/lib/hooks";
import { useI18n, type MessageKey } from "@/lib/i18n";

/**
 * Translated provenance badge. While synthetic demo data exists, nothing is shown as "Verified":
 * the badge says "Demo data" instead.
 */
export function ProvenanceBadge({ provenance }: { provenance: DataProvenance }) {
  const { t } = useI18n();
  const demo = useDataStatus().data?.demoData === true;
  if (demo && provenance === "verified") {
    return <BaseBadge provenance="estimated" label={t("prov_demo")} />;
  }
  return <BaseBadge provenance={provenance} label={t(`prov_${provenance}` as MessageKey)} />;
}
