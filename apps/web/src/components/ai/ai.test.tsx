import type { EvidenceItem } from "@gpi/shared-types";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useLocaleStore } from "@/lib/i18n";
import type { AssistantMessage, ReportDetail } from "@/lib/types";
import { AnswerView } from "./answer";
import { ReportView } from "./report-view";

vi.mock("@/lib/hooks", () => ({ useDataStatus: () => ({ data: undefined }) }));

afterEach(() => {
  cleanup();
  useLocaleStore.setState({ locale: "en" });
});

const evidence: EvidenceItem[] = [
  {
    id: "E1",
    kind: "series",
    title: "Search interest (test source)",
    text: "Latest value 80.",
    provenance: "verified",
    source: { key: "test", name: "Test Source" },
    observedAt: "2026-11-29",
    refs: {},
  },
];

const message: AssistantMessage = {
  role: "assistant",
  model: "test-model",
  createdAt: "2026-12-01T00:00:00Z",
  analysis: { intent: "demand", language: "en", countryCodes: ["BD"] },
  evidence,
  answer: {
    summary: "",
    findings: [
      {
        statement: "Interest index is 80.",
        kind: "verified_fact",
        provenance: "verified",
        evidenceIds: ["E1"],
      },
    ],
    risks: [],
    missingData: ["Sales volume is not available."],
    followUpQuestions: ["What about competition?"],
    warnings: ["Removed a statement with an unsupported number (9999)."],
  },
};

describe("AnswerView", () => {
  it("labels statements, explains a withheld summary and shows removals", () => {
    render(<AnswerView m={message} onFollowUp={() => {}} />);
    expect(screen.getByText("Verified fact")).toBeInTheDocument();
    expect(screen.getByText(/summary was withheld/)).toBeInTheDocument();
    expect(screen.getByText("Removed by evidence checks")).toBeInTheDocument();
    expect(screen.getByText("Sales volume is not available.")).toBeInTheDocument();
  });

  it("expands an evidence id into its source", () => {
    render(<AnswerView m={message} />);
    const chip = screen.getByRole("button", { name: "E1" });
    expect(chip).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(chip);
    expect(chip).toHaveAttribute("aria-expanded", "true");
    expect(screen.getAllByText(/Test Source/).length).toBeGreaterThan(0);
  });

  it("sends follow-up questions back", () => {
    const onFollowUp = vi.fn();
    render(<AnswerView m={message} onFollowUp={onFollowUp} />);
    fireEvent.click(screen.getByRole("button", { name: "What about competition?" }));
    expect(onFollowUp).toHaveBeenCalledWith("What about competition?");
  });

  it("translates labels into Bengali", () => {
    useLocaleStore.setState({ locale: "bn" });
    render(<AnswerView m={message} />);
    expect(screen.getByText("যাচাইকৃত তথ্য")).toBeInTheDocument();
  });
});

const report: ReportDetail = {
  id: "r1",
  kind: "market",
  title: "Test report",
  status: "completed",
  language: "en",
  productId: null,
  isShared: false,
  createdAt: "2026-12-01T00:00:00Z",
  completedAt: "2026-12-01T00:05:00Z",
  methodology: "Deterministic methodology text.",
  limitations: ["No sales data."],
  periodStart: "2025-10-01",
  periodEnd: "2026-11-29",
  model: "test-model",
  error: null,
  shareToken: null,
  country: { code: "BD", name: "Bangladesh", currency: "BDT" },
  sources: [],
  content: {
    title: "Test report",
    executiveSummary: "Summary text.",
    sections: [{ heading: "Demand", findings: message.answer.findings }],
    opportunities: [],
    risks: [],
    recommendations: [
      {
        body: "Start small.",
        kind: "action",
        confidence: "low",
        evidenceIds: ["E1"],
        provenance: "ai_generated",
      },
    ],
    missingData: [],
    warnings: [],
    evidence,
  },
};

describe("ReportView", () => {
  it("shows country, period, recommendations with confidence, methodology and sources", () => {
    render(<ReportView r={report} />);
    expect(screen.getByText("Bangladesh (BDT)")).toBeInTheDocument();
    expect(screen.getByText("Start small.")).toBeInTheDocument();
    expect(screen.getByText(/Confidence: Low/)).toBeInTheDocument();
    expect(screen.getByText("Deterministic methodology text.")).toBeInTheDocument();
    expect(screen.getByText("No sales data.")).toBeInTheDocument();
    expect(screen.getByText("Sources (1)")).toBeInTheDocument();
  });

  it("renders nothing for a report without content", () => {
    const { container } = render(<ReportView r={{ ...report, status: "failed", content: null }} />);
    expect(container).toBeEmptyDOMElement();
  });
});
