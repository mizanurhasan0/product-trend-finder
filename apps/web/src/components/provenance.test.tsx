import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useLocaleStore } from "@/lib/i18n";
import { ProvenanceBadge } from "./provenance";

let demoData = false;
vi.mock("@/lib/hooks", () => ({ useDataStatus: () => ({ data: { demoData } }) }));

afterEach(() => {
  cleanup();
  demoData = false;
  useLocaleStore.setState({ locale: "en" });
});

describe("ProvenanceBadge", () => {
  it("is translated into Bengali", () => {
    useLocaleStore.setState({ locale: "bn" });
    render(<ProvenanceBadge provenance="estimated" />);
    expect(screen.getByText("অনুমিত")).toBeTruthy();
  });

  it("shows Verified for real data", () => {
    render(<ProvenanceBadge provenance="verified" />);
    expect(screen.getByText("Verified")).toBeTruthy();
  });

  it("never says Verified while demo data exists", () => {
    demoData = true;
    render(<ProvenanceBadge provenance="verified" />);
    expect(screen.queryByText("Verified")).toBeNull();
    expect(screen.getByText("Demo data")).toBeTruthy();
  });
});
