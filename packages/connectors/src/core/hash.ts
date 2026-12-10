import { createHash } from "node:crypto";

/** JSON with sorted keys so equal payloads always hash equally. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`)
    .join(",")}}`;
}

export const hashPayload = (payload: unknown): string =>
  createHash("sha256").update(stableStringify(payload)).digest("hex");

/** Removes duplicates within one batch (same external id + keyword + payload). */
export function dedupeRaw<T extends { externalId?: string; keyword?: string; payload: unknown }>(
  items: T[],
): T[] {
  const seen = new Set<string>();
  return items.filter((i) => {
    const key = `${i.externalId ?? ""}|${i.keyword ?? ""}|${hashPayload(i.payload)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
