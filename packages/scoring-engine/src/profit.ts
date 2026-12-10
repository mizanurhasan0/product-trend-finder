/**
 * Per-unit profit calculator. Pure and deterministic; all amounts are in one currency (BDT by default).
 * Every input can be flagged as an estimate so results never present guesses as known costs.
 */

export const PROFIT_COST_FIELDS = [
  "purchasePrice",
  "shippingCost",
  "customsCost",
  "packagingCost",
  "deliveryCost",
  "marketingCost",
  "paymentFeePct",
  "returnAllowancePct",
  "wholesalePrice",
  "sellingPrice",
] as const;
export type ProfitField = (typeof PROFIT_COST_FIELDS)[number];

export interface ProfitInputs {
  currency: string;
  /** Planned selling price per unit (retail). */
  sellingPrice: number;
  /** Unit purchase cost from the supplier. */
  purchasePrice: number;
  /** Optional price per unit when selling wholesale to resellers. */
  wholesalePrice?: number | null;
  shippingCost: number; // per unit, to your warehouse
  customsCost: number; // per unit import duties/clearing
  packagingCost: number; // per unit
  deliveryCost: number; // per unit, to the customer
  /** Total marketing budget for the batch (a fixed cost). */
  marketingCost: number;
  /** Payment gateway / COD fee, percent of selling price. */
  paymentFeePct: number;
  /** Expected loss from returns, percent of selling price. */
  returnAllowancePct: number;
  /** Units in the batch; needed to spread fixed costs. */
  quantity?: number | null;
  /** Fields the user marked as estimates rather than known costs. */
  estimatedFields?: ProfitField[];
}

export interface ProfitResult {
  currency: string;
  landedCostPerUnit: number;
  variableCostPerUnit: number;
  marketingPerUnit: number | null;
  totalCostPerUnit: number | null;
  grossProfitPerUnit: number;
  contributionPerUnit: number;
  netProfitPerUnit: number | null;
  profitMarginPct: number | null;
  breakEvenPrice: number | null;
  breakEvenQuantity: number | null;
  wholesale: { profitPerUnit: number; marginPct: number | null } | null;
  totals: { quantity: number; revenue: number; totalCost: number; netProfit: number } | null;
  estimatedFields: ProfitField[];
  /** All results depend on estimates when any input is an estimate. */
  provenance: "estimated";
  warnings: string[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function calculateProfit(i: ProfitInputs): ProfitResult {
  const warnings: string[] = [];
  const pct = (i.paymentFeePct + i.returnAllowancePct) / 100;
  const landed = i.purchasePrice + i.shippingCost + i.customsCost + i.packagingCost;
  const variable = landed + i.deliveryCost + i.sellingPrice * pct;
  const contribution = i.sellingPrice - variable;
  const qty = i.quantity && i.quantity > 0 ? i.quantity : null;

  let marketingPerUnit: number | null;
  if (i.marketingCost === 0) marketingPerUnit = 0;
  else if (qty) marketingPerUnit = i.marketingCost / qty;
  else {
    marketingPerUnit = null;
    warnings.push(
      "Enter a quantity to spread the marketing budget per unit; net profit per unit needs it.",
    );
  }

  const net = marketingPerUnit === null ? null : contribution - marketingPerUnit;
  const margin = net === null || i.sellingPrice <= 0 ? null : (net / i.sellingPrice) * 100;

  let breakEvenPrice: number | null = null;
  if (pct >= 1)
    warnings.push("Fees and returns at 100% or more of the price make any price unprofitable.");
  else if (marketingPerUnit !== null)
    breakEvenPrice = (landed + i.deliveryCost + marketingPerUnit) / (1 - pct);

  let breakEvenQuantity: number | null = null;
  if (contribution <= 0)
    warnings.push(
      "Each sale loses money before marketing: the price does not cover per-unit costs.",
    );
  else breakEvenQuantity = i.marketingCost > 0 ? Math.ceil(i.marketingCost / contribution) : 0;

  if (net !== null && net < 0 && contribution > 0)
    warnings.push("The marketing budget is larger than the batch can earn back at this quantity.");

  const wholesale =
    i.wholesalePrice !== undefined && i.wholesalePrice !== null && i.wholesalePrice > 0
      ? {
          profitPerUnit: r2(i.wholesalePrice - landed),
          marginPct: r2(((i.wholesalePrice - landed) / i.wholesalePrice) * 100),
        }
      : null;

  const totals =
    qty !== null
      ? {
          quantity: qty,
          revenue: r2(i.sellingPrice * qty),
          totalCost: r2(variable * qty + i.marketingCost),
          netProfit: r2(contribution * qty - i.marketingCost),
        }
      : null;

  const estimatedFields = [...new Set(i.estimatedFields ?? [])];
  if (estimatedFields.length)
    warnings.push(
      `Results rely on estimated inputs (${estimatedFields.join(", ")}); replace them with real quotes before deciding.`,
    );

  return {
    currency: i.currency,
    landedCostPerUnit: r2(landed),
    variableCostPerUnit: r2(variable),
    marketingPerUnit: marketingPerUnit === null ? null : r2(marketingPerUnit),
    totalCostPerUnit: marketingPerUnit === null ? null : r2(variable + marketingPerUnit),
    grossProfitPerUnit: r2(i.sellingPrice - landed),
    contributionPerUnit: r2(contribution),
    netProfitPerUnit: net === null ? null : r2(net),
    profitMarginPct: margin === null ? null : r2(margin),
    breakEvenPrice: breakEvenPrice === null ? null : r2(breakEvenPrice),
    breakEvenQuantity,
    wholesale,
    totals,
    estimatedFields,
    provenance: "estimated",
    warnings,
  };
}
