import { expect, it } from "vitest";
import {
  approveAssessment, assessmentArtifact, assessmentGate, assessmentRevision, assessmentStatus, dispatchedStatus,
  withheldApproval, withheldDispatch,
} from "../__fixtures__/assessment-review";
import type { OperatorFeedbackDisposition } from "../operator-contracts/core-client/core-types";
import type { OperatorAssessmentRead } from "../operator-contracts/projections/assessment-status";
import { selectAssessmentFeedbackItems, type AssessmentFeedbackItem } from "./assessment-feedback";
import {
  EMPTY_DRAFT, EMPTY_ITEM_DRAFT, selectAssessmentDecisionContext, selectAssessmentReadContext, selectAssessmentStatusRead, selectAssessmentFinalDecisions, selectAssessmentPresentation, selectAssessmentSummary,
  selectAssessmentViewerInput, selectDecisionDispositions, selectDraftDispositions, selectItemActions,
  type AssessmentItemDraft, type AssessmentStatusRead,
} from "./assessment-review";

it("trims rejects, dispatches, and follow-up rejections while omitting incomplete choices", () => {
  const status = assessmentStatus({ items: ["p1", "dispatch", "no-recipients", "blank"].map((item) => ({ item, assignments: [] })) });
  const choices = {
    p1: { ...EMPTY_ITEM_DRAFT, instruction: " Already addressed " },
    dispatch: { kind: "dispatch", instruction: " Fix it ", recipients: ["builder"] },
    "no-recipients": { kind: "dispatch", instruction: "Fix it", recipients: [] },
    blank: { kind: "dispatch", instruction: " ", recipients: ["builder"] },
  } as const satisfies Readonly<Record<string, AssessmentItemDraft>>;
  expect(selectDraftDispositions({ status, draft: { ...EMPTY_DRAFT, choices, follow_ups: { a1: " Out of scope ", a2: " " } } }))
    .toEqual([
      { kind: "reject", item: "p1", reason: "Already addressed" },
      { kind: "dispatch", item: "dispatch", instruction: "Fix it", recipients: ["builder"] },
      { kind: "reject_follow_up", assignment: "a1", reason: "Out of scope" },
    ]);
});

const dispositions = [
  { kind: "reject", item: "p1", reason: "Already addressed" },
  { kind: "dispatch", item: "p2", instruction: "Fix it", recipients: ["builder"] },
  { kind: "dispatch", item: "op", instruction: "Correct it", recipients: ["builder"] },
  { kind: "reject_follow_up", assignment: "a1", reason: "Out of scope" },
] satisfies OperatorFeedbackDisposition[];

it.each([
  ["approve_assessment", [0, 3]], ["dispatch_feedback", [0, 1]], ["direct_correction", [0, 2]], ["plain", [0]],
] as const)("filters dispositions for %s", (operation, indices) => {
  expect(selectDecisionDispositions({ dispositions, operation,
    item_sources: [{ item: "op", origin: "operator", instruction: "Correct it", proposal_key: null }],
  })).toEqual(indices.map((index) => dispositions[index]));
});

function items(status: OperatorAssessmentRead = assessmentStatus()): readonly AssessmentFeedbackItem[] {
  return selectAssessmentFeedbackItems({ status, body: null, proposal_paths: [], workers: [] });
}

function actions(status = assessmentStatus(), draft = EMPTY_ITEM_DRAFT, gate = assessmentGate()) {
  const [item] = items(status);
  if (!item) throw new Error("Expected a feedback item");
  return selectItemActions({ item, draft, gate });
}

it("offers an unresolved proposal a choice and rejection reason", () => {
  expect(actions()).toMatchObject({ can_choose_disposition: true, text_label: "Rejection reason", shows_recipients: false, authorize: null });
});

it.each([
  ["", [], true], ["Fix it", [], true], ["", ["builder"], true], ["Fix it", ["builder"], false],
] as const)("offers dispatch authorization with instruction %j and recipients %j", (instruction, recipients, is_disabled) => {
  expect(actions(assessmentStatus(), { kind: "dispatch", instruction, recipients })).toMatchObject({
    text_label: "Instruction", shows_recipients: true, authorize: { target_revision_id: "build:1", is_disabled },
  });
});

it("keeps a withheld authorization visible with its reason", () => {
  expect(actions(assessmentStatus(), { kind: "dispatch", instruction: "Fix it", recipients: ["builder"] },
    assessmentGate(assessmentRevision(1), [withheldDispatch]))).toMatchObject({
    shows_recipients: false, authorize: { is_disabled: true, withheld_reason: withheldDispatch.disabled_reason },
  });
});

it("allows a returned assignment to be dispatched again or rejected", () => {
  expect(actions(dispatchedStatus("returned_for_update"))).toMatchObject({
    text_label: "Instruction", shows_recipients: true, authorize: { target_revision_id: "build:1" }, follow_up_assignments: ["a1"],
  });
});

it("counts items by progress and reports withheld decisions", () => {
  const gate = assessmentGate(assessmentRevision(1), [withheldApproval]);
  expect(selectAssessmentSummary({
    items: [...items(), ...items(dispatchedStatus("awaiting_update")), ...items(dispatchedStatus("awaiting_verification")),
      ...items(dispatchedStatus("returned_for_update"))],
    decisions: selectAssessmentFinalDecisions({ gate, includes_plain: false }),
  })).toEqual({
    undecided_count: 1, returned_count: 1, awaiting_update_count: 1, awaiting_verification_count: 1,
    next_decisions: [], blocked_decisions: [{ label: "Accept", reason: "Decide every proposal first." }],
  });
});

it("lists available next decisions when there are no unresolved items", () => {
  const gate = assessmentGate(assessmentRevision(1), [approveAssessment]);
  expect(selectAssessmentSummary({
    items: items(dispatchedStatus("assessor_verified")), decisions: selectAssessmentFinalDecisions({ gate, includes_plain: false }),
  })).toMatchObject({ undecided_count: 0, next_decisions: ["Accept"] });
});

it("only includes the plain actions when asked", () => {
  const gate = assessmentGate();
  expect(selectAssessmentFinalDecisions({ gate, includes_plain: true }).map(({ kind, definition }) => [kind, definition.label]))
    .toEqual([["adjudication", "Accept"], ["adjudication", "Send feedback to builder"], ["plain", "Request assessment changes"]]);
});

const revision = assessmentRevision(1);
const assessment = selectAssessmentViewerInput({ artifact: assessmentArtifact(), revision });
const readInput = { input: assessment, gate: assessmentGate(), run_id: "run-1", revision_id: revision.id };
const { address } = selectAssessmentReadContext(readInput);

it("enables reads for assessment operations or an open review of the selected revision", () => {
  if (!assessment) throw new Error("Expected an assessment address");
  const input = { ...assessment, has_assessment_operations: false };
  expect(selectAssessmentReadContext({ ...readInput, input })).toMatchObject({ enabled: true, has_open_adjudication: true });
  expect(selectAssessmentReadContext({ ...readInput, input, revision_id: assessmentRevision(2).id })).toMatchObject({ enabled: false, has_open_adjudication: false });
  expect(selectAssessmentReadContext({ ...readInput, gate: null })).toMatchObject({ enabled: true, has_open_adjudication: false });
  expect(selectAssessmentReadContext({ ...readInput, input: null }).enabled).toBe(false);
});

it("uses read errors ahead of cached status and suppresses disabled reads", () => {
  const data = assessmentStatus();
  const error = new Error("read failed");
  expect(selectAssessmentStatusRead(false, { data, error })).toEqual({ kind: "disabled" });
  expect(selectAssessmentStatusRead(true, { data, error })).toEqual({ kind: "error", message: "read failed" });
  expect(selectAssessmentStatusRead(true, { data: undefined, error: null })).toEqual({ kind: "loading" });
  expect(selectAssessmentStatusRead(true, { data, error: null })).toEqual({ kind: "loaded", status: data });
});

it.each([
  [{ kind: "disabled" }, null], [{ kind: "loading" }, null], [{ kind: "error", message: "read failed" }, "read failed"],
] as const satisfies readonly (readonly [AssessmentStatusRead, string | null])[])("shows the body for a %j read", (read, error) => {
  expect(selectAssessmentPresentation({ read, address, revision_id: revision.id, has_open_adjudication: true })).toEqual({ kind: "body", error });
});

it.each([
  [false, true, true, "superseded"], [true, true, true, "active"], [true, false, true, "report"], [true, false, false, "in_progress"],
] as const)("selects %s/%s/%s as %s", (is_current, has_open_adjudication, approved, kind) => {
  const status = assessmentStatus(approved ? { approval: { kind: "approved", approval: "decision-2" } } : {});
  const revision_id = is_current ? revision.id : assessmentRevision(2).id;
  expect(selectAssessmentPresentation({ read: { kind: "loaded", status }, address, revision_id, has_open_adjudication }).kind).toBe(kind);
});

it("disables assessment addressing for a non-composite artifact id", () => {
  expect(selectAssessmentViewerInput({ artifact: { ...assessmentArtifact(), id: "assessment" }, revision: assessmentRevision(1) })).toBeNull();
});

it("offers decisions only for a current pending review with a subject and review step", () => {
  const status = assessmentStatus();
  const presentation = { kind: "active", status } as const;
  const input = { presentation, address, subject: "build:1", review: "assessment_review" };
  expect(selectAssessmentDecisionContext(input)).toEqual({ address, subject: input.subject, review: input.review, status });
  for (const patch of [{ subject: null }, { review: null }, { address: null },
    { presentation: { kind: "superseded" } }, { presentation: { kind: "in_progress", status } },
    { presentation: { kind: "report", status } }, { presentation: { kind: "body", error: "read failed" } },
    { presentation: { kind: "active", status: assessmentStatus({ approval: { kind: "approved", approval: "decision" } }) } },
  ] as const) expect(selectAssessmentDecisionContext({ ...input, ...patch })).toBeNull();
});
