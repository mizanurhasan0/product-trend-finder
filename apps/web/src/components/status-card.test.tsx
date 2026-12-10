import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StatusCard } from "./status-card";

describe("StatusCard", () => {
  it("shows an operational state with latency", () => {
    render(<StatusCard name="PostgreSQL" status="up" latencyMs={4} />);
    expect(screen.getByText("PostgreSQL")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Operational");
    expect(screen.getByText("4 ms")).toBeInTheDocument();
  });
  it("surfaces errors when a dependency is down", () => {
    render(<StatusCard name="Redis" status="down" error="timeout after 3s" />);
    expect(screen.getByRole("status")).toHaveTextContent("Unreachable");
    expect(screen.getByText("timeout after 3s")).toBeInTheDocument();
  });
});
