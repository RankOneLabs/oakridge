import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import currentBrief from "../__fixtures__/current-brief.json";
import { ArtifactReview } from "../components/organisms/ArtifactReview";
import type { ArtifactDetail, ParkedGate } from "../artifact-types";
import { invalidateCachedRunUnits } from "../client";
import {
  ARTIFACT_FIXTURE, PARKED_GATE_FIXTURE, approveAssessment, assessmentApproval, assessmentArtifact, assessmentFetch, approvedFixture,
  assessmentGate, assessmentRevision, assessmentStatus, directCorrection, dispatchFeedback, dispatchedStatus,
  feedbackAssignment, json, progressLabels, reassessmentStatus, recordedDecision,
  requestAssessmentChanges, withheldApproval, withheldDispatch, describedArtifact, revisedArtifact,
  pullRequestArtifact, gradingArtifact, reassessmentFixture, dispatchFixture, seedArtifact, type FeedbackLoopFixture,
  gradingFetch, seedReassessment, allAssignmentProgress,
} from "../__fixtures__/assessment-review";
import { useAssessmentDrafts } from "../state/assessmentDrafts";
import { useGradingVisibility } from "../state/gradingVisibility";

vi.mock("../hooks/useCohortArtifact", () => ({ useCohortArtifact: () => ({ kind: "missing" }) }));

function wrap(ui: ReactElement, artifact: ArtifactDetail | null = ARTIFACT_FIXTURE, gates: ParkedGate[] = []) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  if (artifact) seedArtifact(client, artifact, gates);
  render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
  return client;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  invalidateCachedRunUnits(null);
  useAssessmentDrafts.setState({ drafts: new Map() });
});

describe("ArtifactReview", () => {
  it("renders artifact type, producing stage, and revision body", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(json(ARTIFACT_FIXTURE));
    wrap(<ArtifactReview artifactId="art-1" />);
    expect((await screen.findByTestId("or-artifact-type")).textContent).toBe("spec_v2");
    expect(screen.getByTestId("or-artifact-stage").textContent).toBe("spec");
    expect(screen.getByTestId("or-revision-body").textContent).toContain("Spec body");
    expect(screen.getByTestId("or-revision-validation").textContent).toContain("true");
    expect(fetch.mock.calls.some(([url]) => /\/history|\/assessments\//.test(String(url)))).toBe(false);
  });
  it("shows revision status chip", async () => {
    wrap(<ArtifactReview artifactId="art-1" />);
    expect((await screen.findByTestId("or-revision-status")).textContent).toBe("approved");
  });
  it("uses the review descriptor layout and action labels for an artifact-local gate", async () => {
    const gates = [{ ...PARKED_GATE_FIXTURE, artifact_revision_id: "rev-1", resume_actions: ["approve"] }];
    wrap(<ArtifactReview artifactId="art-1" />, describedArtifact, gates);
    expect((await screen.findByTestId("or-artifact-detail")).dataset.reviewLayout).toBe("report");
    expect(screen.getByTestId("or-artifact-gate-actions")).toBeTruthy();
    expect(screen.getByTestId("or-decision-approve").textContent).toContain("Approve discrepancy report");
    const sections = Array.from(screen.getByTestId("or-descriptor-sections").querySelectorAll("[data-artifact-section]"));
    expect(sections.map((section) => section.getAttribute("data-artifact-section"))).toEqual(["summary", "details"]);
  });
  it("loads run-scoped gates and only offers actions for the selected revision", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(json(revisedArtifact));
    wrap(<ArtifactReview artifactId="art-1" />, revisedArtifact, [{ ...PARKED_GATE_FIXTURE, artifact_revision_id: "rev-2" }]);
    expect(await screen.findByTestId("or-artifact-gate-actions")).toBeTruthy();
    fireEvent.click(screen.getByTestId("or-rev-tab-0"));
    expect(screen.queryByTestId("or-artifact-gate-actions")).toBeNull();
    expect(fetchSpy.mock.calls.some(([input]) => String(input).includes("/runs/run-1/gates"))).toBe(false);
  });
  it.each([false, true])("shows a decision box only for a declared plain action (plain action offered: %s)", async hasPlain => {
    renderAssessment({ gates: [assessmentGate(assessmentRevision(1), hasPlain ? [approveAssessment, requestAssessmentChanges] : [approveAssessment])] });
    await screen.findByTestId("or-assessment-viewer");
    const plain = screen.queryByTestId("or-artifact-gate-actions");
    expect(Boolean(plain)).toBe(hasPlain);
    if (hasPlain) expect(plain?.textContent).toBe("Request changesDescribe what the producer needs to change.Request assessment changes");
  });
  it("offers assessment approval alongside an unregistered contract view", async () => {
    renderAssessment({ artifact: { ...assessmentArtifact(), component_id: "unregistered" },
      gates: [assessmentGate(assessmentRevision(1), [{ ...approveAssessment, label: "Approve reading" }])] });
    expect(await screen.findByRole("button", { name: "Approve reading" })).toBeTruthy();
  });
  it("shows an artifact fetch error", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ error: "not found" }, 404));
    wrap(<ArtifactReview artifactId="bad-id" />, null);
    expect(await screen.findByTestId("or-artifact-detail-error")).toBeTruthy();
  });
});
it("leaves navigation to the pane frame", () => {
  wrap(<ArtifactReview artifactId="art-1" />);
  expect(screen.queryByText("← Back")).toBeNull();
});

describe("artifact presentation", () => {
  it("defaults to rendered and uses the same pinned revision in the structured tree and raw formats", async () => {
    wrap(<ArtifactReview artifactId="art-1" revisionId="rev-1" />, pullRequestArtifact);
    expect(screen.getByRole("tab", { name: "rendered" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByRole("tab", { name: "structured" }));
    expect(screen.getByTestId("or-revision-panel").getAttribute("data-revision-id")).toBe("rev-1");
    expect(screen.getByTestId("or-revision-body").textContent).toContain("Earlier content");
    expect(screen.getByTestId("or-revision-yaml").textContent).toContain("Earlier content");
    expect(screen.queryByRole("button", { name: /edit/i })).toBeNull();
  });
  it("reports an unavailable pinned revision instead of falling forward to latest", () => {
    wrap(<ArtifactReview artifactId="art-1" revisionId="absent" />);
    expect(screen.getByText("Recorded revision absent is unavailable.")).toBeTruthy();
  });
});
it("keeps grade controls and blind state across presentation switches", async () => {
  useGradingVisibility.setState({ revealed_item_keys: new Set() });
  vi.spyOn(globalThis, "fetch").mockImplementation(gradingFetch);
  wrap(<ArtifactReview artifactId="art-1" onOpenItem={() => {}} />, gradingArtifact);
  fireEvent.click(screen.getByRole("tab", { name: "structured" }));
  expect(screen.getByRole("button", { name: "Open grading at /build_items/0" })).toBeTruthy();
  expect(screen.queryAllByTestId("or-automatic-grades")).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "Show automatic grades" }));
  await waitFor(() => expect(useGradingVisibility.getState().revealed_item_keys.size).toBe(currentBrief.build_items.length));
  fireEvent.click(screen.getByRole("tab", { name: "rendered" }));
  expect(screen.getByRole("button", { name: "Hide automatic grades" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Hide automatic grades" }));
  fireEvent.click(screen.getByRole("tab", { name: "structured" }));
  expect(screen.queryAllByTestId("or-automatic-grades")).toHaveLength(0);
});

function renderAssessment(fixture: FeedbackLoopFixture = {}) {
  const artifact = fixture.artifact ?? assessmentArtifact();
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(assessmentFetch(fixture));
  const client = wrap(<ArtifactReview artifactId={artifact.id} />, artifact, fixture.gates ?? [assessmentGate()]);
  return {
    client, fetch,
    requests: (path: string) => fetch.mock.calls.filter(([url]) => String(url).includes(path)),
    postBody: async (path: string) => {
      const { request_id, ...body } = await waitFor(() => {
        const match = fetch.mock.calls.find(([url, init]) => init?.method === "POST" && String(url).endsWith(path));
        return JSON.parse(String(match?.[1]?.body));
      });
      expect(typeof request_id).toBe("string");
      return body;
    },
  };
}
const editAssessment = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const assessmentButton = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const assessmentDraftValues = () => ["Rejection reason", "Operator feedback"].map((label) => screen.getByLabelText<HTMLTextAreaElement>(label).value);
const decisionPath = "/reviews/assessment_review/decide";
describe("assessment feedback loop", () => {
  it("places the summary and evidenced proposal before the single final decision region", async () => {
    renderAssessment({ gates: [assessmentGate(assessmentRevision(1), [withheldApproval, dispatchFeedback, requestAssessmentChanges])] });
    const item = await screen.findByTestId("or-assessment-item"), viewer = screen.getByTestId("or-assessment-viewer");
    const summary = within(viewer).getByTestId("or-assessment-summary");
    const region = screen.getByTestId("or-assessment-decisions");
    expect([summary.compareDocumentPosition(item), item.compareDocumentPosition(region)])
      .toEqual([Node.DOCUMENT_POSITION_FOLLOWING, Node.DOCUMENT_POSITION_FOLLOWING]);
    expect(viewer.textContent).not.toContain("current-head");
    expect(item.dataset.disposition).toBe("undecided");
    expect(within(item).getByRole("heading").textContent).toBe("Fix the regression");
    expect(within(item).getByTestId("or-assessment-evidence").textContent).toBe("Cites /files/regression.ts in build:1");
    expect(summary.textContent).toMatch(/1 item needs a decision.*Accept is unavailable: Decide every proposal first\./);
    for (const label of ["Disposition", "Rejection reason"]) expect(within(item).getByLabelText(label)).toBeTruthy();
    for (const name of ["Accept", "Send feedback to builder", "Request assessment changes"])
      expect(screen.getAllByRole("button", { name })).toHaveLength(1);
    expect(assessmentButton("Accept").disabled).toBe(true);
    expect(within(region).getByRole("status").textContent).toContain("Decide every proposal first.");
  });
  it.each(progressLabels.slice(0, 2))("shows dispatched feedback while progress is %s without an open gate", async (progress, label) => {
    renderAssessment({ gates: [], status: dispatchedStatus(progress) });
    const item = await screen.findByTestId("or-assessment-item");
    expect(item.dataset.disposition).toBe("dispatched");
    expect(within(item).getByTestId("or-assignment-progress").textContent).toBe(`Builder${label}`);
    expect(screen.getByTestId("or-assessment-summary").textContent).toContain(`1 ${label.toLowerCase()}`);
    expect(screen.getByTestId("or-assessment-viewer").querySelector("input, button, select, textarea")).toBeNull();
    expect(screen.queryByTestId("or-assessment-decisions")).toBeNull();
  });
  it.each(["returned_for_update", "assessor_verified"] as const)("shows carried-over feedback that is %s on reassessment", async (progress) => {
    renderAssessment(reassessmentFixture(progress, progress === "returned_for_update" ? [withheldApproval, dispatchFeedback] : [approveAssessment]));
    const item = await screen.findByTestId("or-assessment-item");
    expect(within(item).getByRole("heading").textContent).toBe("Carry over this correction");
    expect(within(item).queryByTestId("or-assessment-evidence")).toBeNull();
    const returned = progress === "returned_for_update";
    expect(screen.getByTestId("or-assessment-summary").textContent).toContain(returned ? "1 returned for update" : "Next step: Accept");
    if (returned) {
      expect(within(item).getByTestId("or-assessment-returned").textContent).toBe("Returned for update");
      expect(within(item).getByLabelText("Follow-up rejection reason for Builder")).toBeTruthy();
      expect(screen.getAllByRole("button", { name: "Authorize dispatch" })).toHaveLength(1);
    } else expect(assessmentButton("Accept").disabled).toBe(false);
  });
  it("shows all five progress labels for one item", async () => {
    renderAssessment({ gates: [], status: allAssignmentProgress });
    const rows = await screen.findAllByTestId("or-assignment-progress");
    expect(rows.map((row) => [row.dataset.progress, row.textContent])).toEqual(progressLabels.map(([progress, label]) => [progress, `Builder${label}`]));
  });
  it.each([
    ["Rejection reason", { kind: "reject", item: "p1", reason: "Already addressed" }],
    ["Follow-up rejection reason for Builder", { kind: "reject_follow_up", assignment: "a1", reason: "Out of scope" }],
    ["Follow-up rejection reason for Assessor", { kind: "reject_follow_up", assignment: "a2", reason: "Already fixed" }],
  ] as const)("records %s with approval", async (label, disposition) => {
    const { postBody } = renderAssessment(disposition.kind === "reject" ? {} : { status: dispatchedStatus("returned_for_update", ["builder", "assessor"]) });
    fireEvent.change(await screen.findByLabelText(label), { target: { value: ` ${disposition.reason} ` } });
    fireEvent.click(assessmentButton("Accept"));
    expect(await postBody(decisionPath)).toEqual({ decision: "accept", target: "assessment:1", assessed_revision: "build:1", dispositions: [disposition] });
  });
  it.each(["new proposal", "returned proposal", "operator item"] as const)("authorizes and dispatches a %s", async (scenario) => {
    const operator = scenario === "operator item";
    const definition = operator ? directCorrection : dispatchFeedback;
    const { postBody } = renderAssessment(dispatchFixture(scenario));
    await screen.findByTestId("or-assessment-item");
    if (scenario === "new proposal") editAssessment("Disposition", "dispatch");
    editAssessment("Instruction", " Update the text ");
    fireEvent.click(screen.getByRole("checkbox", { name: "Builder" }));
    fireEvent.click(assessmentButton("Authorize dispatch"));
    expect(await postBody("/feedback/p1/authorizations")).toEqual({
      item: "p1", target_revision: operator ? "assessment:2" : "build:1", recipients: ["builder"], instruction: "Update the text",
    });
    await waitFor(() => expect(assessmentButton(definition.label).disabled).toBe(false));
    fireEvent.click(assessmentButton(definition.label));
    expect(await postBody(decisionPath)).toEqual({ decision: definition.key, target: "assessment:2", assessed_revision: "build:1",
      dispositions: [{ kind: "dispatch", item: "p1", recipients: ["builder"], instruction: "Update the text" }],
    });
  });
  it("adds operator feedback and clears the submitted draft", async () => {
    const { postBody } = renderAssessment(), input = await screen.findByLabelText<HTMLTextAreaElement>("Operator feedback");
    fireEvent.change(input, { target: { value: " Correct the summary " } });
    fireEvent.click(assessmentButton("Add feedback"));
    expect(await postBody("/assessments/assessment/feedback")).toEqual({ instruction: "Correct the summary", citation: null });
    await waitFor(() => expect(input.value).toBe(""));
  });
  it("keeps withheld dispatch controls and their reasons beside the relevant controls", async () => {
    renderAssessment({ gates: [assessmentGate(assessmentRevision(1), [withheldDispatch])] });
    const item = await screen.findByTestId("or-assessment-item");
    editAssessment("Disposition", "dispatch");
    for (const label of ["Authorize dispatch", withheldDispatch.label]) expect(assessmentButton(label).disabled).toBe(true);
    expect(within(item).queryByRole("checkbox")).toBeNull();
    for (const scope of [item, screen.getByTestId("or-assessment-decisions")])
      expect(within(scope).getByRole("status").textContent).toBe(` — ${withheldDispatch.disabled_reason}`);
  });
  it("disables item and decision controls together while a decision is pending", async () => {
    renderAssessment({ post: () => new Promise(() => {}) });
    const field = await screen.findByLabelText<HTMLSelectElement>("Disposition");
    fireEvent.click(assessmentButton("Accept"));
    await waitFor(() => expect(field.matches(":disabled")).toBe(true));
    for (const label of ["Accept", "Send feedback to builder", "Request assessment changes", "Add feedback"])
      expect(assessmentButton(label).matches(":disabled")).toBe(true);
  });
  it.each(["viewer", "decisions"])("surfaces a failed request in the %s", async (region) => {
    renderAssessment(region === "viewer" ? { statusCode: 500 } : { post: async () => json({}, 500) });
    if (region === "decisions") fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    expect((await within(screen.getByTestId(`or-assessment-${region}`)).findByRole("alert")).textContent).toContain("500");
  });
  it("withholds adjudication decisions when status names a newer revision", async () => {
    renderAssessment({ status: reassessmentStatus("assessor_verified"), gates: [assessmentGate(assessmentRevision(1), [approveAssessment])] });
    expect((await screen.findByRole("status")).textContent).toBe("A newer assessment is available. Open the latest revision to review it.");
    expect(screen.queryByTestId("or-assessment-decisions")).toBeNull();
  });
  it("polls progress and history, preserves drafts through refetch, and starts fresh on reassessment", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fixture: FeedbackLoopFixture = { status: assessmentStatus() };
    const { client, requests } = renderAssessment(fixture);
    await screen.findByLabelText("Rejection reason");
    editAssessment("Rejection reason", "Keep my reason");
    editAssessment("Operator feedback", "Keep my feedback");
    fixture.status = assessmentStatus({ items: [{ item: "p1", assignments: [feedbackAssignment("awaiting_verification")] }] });
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(await screen.findByText("Awaiting assessor verification")).toBeTruthy();
    for (const path of ["/status", "/history?"]) expect(requests(path)).toHaveLength(2);
    expect(assessmentDraftValues()).toEqual(["Keep my reason", "Keep my feedback"]);
    act(() => seedReassessment(client, fixture));
    await waitFor(() => expect(assessmentDraftValues()).toEqual(["", ""]));
  });
  it.each(["assessment", "unregistered"])("shows the approved report from existing reads for the %s view", async (component_id) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const decisions = [recordedDecision(), assessmentApproval];
    const { fetch, requests } = renderAssessment(approvedFixture(decisions, component_id));
    const report = await screen.findByTestId("or-assessment-report");
    expect(within(report).getByText("Approved")).toBeTruthy();
    expect(within(report).getAllByTestId("or-assessment-item").map((item) => [item.dataset.disposition, item.querySelector("h4")?.textContent]))
      .toEqual([["dispatched", "Carry over this correction"], ["rejected", "Add a redundant check"]]);
    for (const text of ["Builder", "Accepted by operator", "Rejected: Already covered.",
      "Follow-up rejected: Follow-up is outside scope.", "Explain the regression."]) expect(await within(report).findByText(text)).toBeTruthy();
    expect(Array.from(within(report).getByTestId("or-assessment-decision-history").querySelectorAll("time"), (time) => time.dateTime))
      .toEqual(decisions.map(({ created_at }) => created_at));
    expect(report.querySelector("input, select, textarea, button")).toBeNull();
    expect(screen.queryByTestId("or-assessment-decisions")).toBeNull();
    expect(fetch.mock.calls.every(([url]) => /\/status$|\/history\?/.test(String(url)))).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(requests("/history?")).toHaveLength(2);
  });
  it("shows a historical revision's body and superseded notice", async () => {
    renderAssessment(approvedFixture());
    await screen.findByTestId("or-assessment-report");
    fireEvent.click(screen.getByTestId("or-rev-tab-0"));
    const viewer = screen.getByTestId("or-assessment-viewer");
    expect(within(viewer).getByRole("status").textContent).toContain("A newer assessment is available.");
    expect(viewer.textContent).toContain("current-head");
    expect(within(viewer).queryByTestId("or-assessment-report")).toBeNull();
  });
  it.each([false, true])("keeps the full assessment body in the structured tab (approved: %s)", async (approved) => {
    renderAssessment(approved ? approvedFixture() : {});
    await screen.findByTestId(approved ? "or-assessment-report" : "or-assessment-items");
    expect(screen.getByRole("tab", { name: "rendered" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByRole("tab", { name: "structured" }));
    expect(screen.getByTestId("or-revision-body").textContent).toContain("current-head");
  });
});
