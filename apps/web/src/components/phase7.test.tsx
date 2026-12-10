import { ApiError } from "@gpi/api-client";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLocaleStore } from "@/lib/i18n";

const mutate = vi.fn();
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("price=1000"),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/profit",
}));
vi.mock("@/components/product-picker", () => ({
  ProductPicker: () => <div data-testid="picker" />,
}));
vi.mock("@/lib/hooks", () => ({
  useDataStatus: () => ({ data: undefined }),
  useSaveProfit: () => ({
    mutate,
    reset: vi.fn(),
    isPending: false,
    isSuccess: false,
    isError: false,
  }),
  useProfitHistory: () => ({ isPending: false, data: { items: [] } }),
  useDeleteProfit: () => ({ mutate: vi.fn() }),
}));

const { default: ProfitPage } = await import("@/app/(app)/profit/page");
const { QueryError } = await import("./admin-guard");

beforeEach(() => mutate.mockReset());
afterEach(() => {
  cleanup();
  useLocaleStore.setState({ locale: "en" });
});

const type = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("Profit calculator", () => {
  it("prefills the selling price from the URL and computes live results", () => {
    render(<ProfitPage />);
    expect(screen.getByLabelText(/^Selling price/)).toHaveValue(1000);
    type(/^Purchase price/, "400");
    type(/^Shipping/, "50");
    type(/^Customs/, "30");
    type(/^Packaging/, "20");
    type(/^Delivery/, "60");
    type(/^Marketing/, "10000");
    type(/^Payment gateway fee/, "2");
    type(/^Return loss allowance/, "3");
    type(/^Quantity/, "100");
    // Same figures as the scoring-engine unit test: net 290, margin 29 %, break-even 26 units.
    expect(screen.getAllByText("Net estimated profit per unit").length).toBeGreaterThan(0);
    // Shown in the results card and in the sticky mobile summary.
    expect(screen.getAllByText("৳ 290.00")).toHaveLength(2);
    expect(screen.getAllByText("29.0%").length).toBeGreaterThan(0);
    expect(screen.getByText("৳ 694.74")).toBeInTheDocument();
    expect(screen.getByText(/26 units/)).toBeInTheDocument();
  });

  it("marks estimated costs and sends them when saving", () => {
    render(<ProfitPage />);
    type(/^Purchase price/, "500");
    const estimate = screen.getAllByLabelText("estimate")[1]!; // shipping
    fireEvent.click(estimate);
    expect(screen.getAllByText("Estimated").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Save calculation" }));
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate.mock.calls[0]![0]).toMatchObject({
      sellingPrice: 1000,
      purchasePrice: 500,
      estimatedFields: ["shippingCost"],
      currency: "BDT",
    });
  });

  it("rejects invalid input instead of showing numbers", () => {
    render(<ProfitPage />);
    type(/^Payment gateway fee/, "150");
    expect(screen.getByText(/Enter a selling price above zero/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save calculation" })).toBeNull();
  });
});

describe("QueryError", () => {
  it("shows a permission message for 403", () => {
    render(<QueryError error={new ApiError("Forbidden", 403)} />);
    expect(screen.getByText(/permission/i)).toBeInTheDocument();
  });
  it("shows a retryable error otherwise", () => {
    const onRetry = vi.fn();
    render(<QueryError error={new ApiError("Boom", 500)} onRetry={onRetry} />);
    fireEvent.click(screen.getByRole("button"));
    expect(onRetry).toHaveBeenCalled();
  });
});

describe("formatDate", () => {
  it("never shifts calendar dates stored as midnight UTC", async () => {
    const { formatDate } = await import("@/lib/i18n");
    expect(formatDate("en", "2026-12-01")).toBe("1 Dec 2026");
    expect(formatDate("en", "2026-12-01T00:00:00.000Z")).toBe("1 Dec 2026");
    expect(formatDate("en", null)).toBe("—");
  });
});
