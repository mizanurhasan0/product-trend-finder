import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DistributionBars } from "./charts/distribution-bars";
import { Pager, ScoreBar, TrendBadge } from "./ui";
import { formatNumber, translate, useLocaleStore } from "@/lib/i18n";

afterEach(() => {
  cleanup();
  useLocaleStore.setState({ locale: "en" });
});

describe("ScoreBar", () => {
  it("shows a number and a meter for real scores", () => {
    render(<ScoreBar label="Demand" value={72.4} />);
    expect(screen.getByText("72")).toBeInTheDocument();
    expect(screen.getByRole("meter", { name: "Demand" })).toHaveAttribute("aria-valuenow", "72");
  });

  it("never draws a bar or a zero for a missing score", () => {
    render(<ScoreBar label="Competition" value={null} />);
    expect(screen.getByText("No data")).toBeInTheDocument();
    expect(screen.queryByRole("meter")).toBeNull();
    expect(screen.queryByText("0")).toBeNull();
  });
});

describe("DistributionBars / TrendBadge", () => {
  it("prints counts and skips empty statuses", () => {
    render(<DistributionBars data={{ trending: 3, stable: 1, viral: 0 }} />);
    expect(screen.getByText("Trending")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.queryByText("Viral")).toBeNull();
  });
  it("labels statuses in the active language", () => {
    useLocaleStore.setState({ locale: "bn" });
    render(<TrendBadge status="viral" />);
    expect(screen.getByText("ভাইরাল")).toBeInTheDocument();
  });
});

describe("Pager", () => {
  it("disables edges and reports changes", () => {
    const onChange = vi.fn();
    render(<Pager page={1} totalPages={3} onChange={onChange} />);
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(onChange).toHaveBeenCalledWith(2);
  });
  it("renders nothing for a single page", () => {
    const { container } = render(<Pager page={1} totalPages={1} onChange={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("i18n helpers", () => {
  it("uses Bengali digits and an em dash for missing numbers", () => {
    expect(formatNumber("bn", 12)).toBe("১২");
    expect(formatNumber("en", null)).toBe("—");
    expect(formatNumber("en", Number.NaN)).toBe("—");
  });
  it("has no empty translations", () => {
    for (const k of ["nav_dashboard", "dash_emptyBody", "estimatedNote", "noData"] as const) {
      expect(translate("bn", k).length).toBeGreaterThan(0);
      expect(translate("bn", k)).not.toBe(translate("en", k));
    }
  });
});
