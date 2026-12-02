import { describe, expect, it } from "vitest";
import { HANDOFF_EXAMPLES as examples, handoffAttempt, handoffDecision, handoffUnit } from "../__fixtures__/read-models";
import { selectUnitHandoff, type AgentActivityKind, type HandoffOwner, type UnitHandoff } from "./unit-handoff";

const operator = { kind: "operator" } as const;
const external = { kind: "external" } as const;
const builder = { kind: "worker", worker_key: "builder", label: "Builder" } as const;
const assessor = { kind: "worker", worker_key: "assessor", label: "Assessor" } as const;

interface ExpectedActivity {
  kind: AgentActivityKind;
  label: string;
  owner: HandoffOwner;
  is_retry: boolean;
}

function expectActivities(example: keyof typeof examples, ...expected: ExpectedActivity[]) {
  const handoff = selectUnitHandoff(examples[example]);
  expect(handoff.kind).toBe("in_flight");
  if (handoff.kind !== "in_flight") return;
  expect(handoff.activities.map(({ attempt_id, ...activity }) => activity)).toEqual(expected);
  expect(handoff.activities.map(({ attempt_id }) => attempt_id)).toEqual(examples[example].attempts
    .filter(({ status }) => status === "running" || status === "pending").map(({ id }) => id));
}

describe("unit handoff rows", () => {
  it("row 1 gives a stall precedence over a running agent", () => {
    expect(selectUnitHandoff(examples.stalled)).toEqual({ kind: "stalled", label: "Stalled", owner: operator });
  });

  it.each([
    ["complete", "Complete"],
    ["cancelled", "Cancelled"],
  ] as const)("row 2 shows a %s unit", (kind, label) => {
    expect(selectUnitHandoff(examples[kind])).toEqual({ kind, label, owner: null });
  });

  it("row 3 shows initial builder work", () => {
    expectActivities("working", { kind: "working", label: "Builder working", owner: builder, is_retry: false });
  });

  it("row 4 shows review of the build as awaiting assessment", () => {
    expect(examples.awaiting_assessment.attempts[1]).toMatchObject({ mode: "review", cause: { kind: "review_of", revision: "build:1" } });
    expectActivities("awaiting_assessment", { kind: "awaiting_assessment", label: "Awaiting assessment", owner: assessor, is_retry: false });
  });

  it("row 5 shows an assignment round revision as revising from feedback", () => {
    expect(examples.revising_from_feedback.attempts[1]).toMatchObject({ mode: "revise", cause: { kind: "assignment_round", round: "round-1" } });
    expectActivities("revising_from_feedback", { kind: "revising_from_feedback", label: "Revising from feedback", owner: builder, is_retry: false });
  });

  it("row 6 shows a revision requested by a decision", () => {
    expect(examples.revising_changes_requested.attempts[0]).toMatchObject({ mode: "revise", cause: { kind: "changes_requested", decision: "d1" } });
    expectActivities("revising_changes_requested", { kind: "revising_changes_requested", label: "Revising — changes requested", owner: builder, is_retry: false });
  });

  it("row 7 shows a reassessment", () => {
    expect(examples.reassessing.attempts[0]).toMatchObject({ mode: "review", cause: { kind: "reassessment", round: "round-1" } });
    expectActivities("reassessing", { kind: "reassessing", label: "Reassessing", owner: assessor, is_retry: false });
  });

  it.each([
    ["retry_initial", "working", "Builder working"],
    ["retry_revise", "revising_changes_requested", "Revising — changes requested"],
    ["retry_review", "awaiting_assessment", "Awaiting assessment"],
    ["retry_assignment_round", "revising_from_feedback", "Revising from feedback"],
  ] as const)("row 8 marks %s as a retry with the activity's label", (example, kind, label) => {
    expectActivities(example, { kind, label, owner: builder, is_retry: true });
  });

  it.each(["awaiting_decision", "code_worker_awaiting_decision"] as const)("row 9 shows %s while no agent is in flight", (example) => {
    expect(selectUnitHandoff(examples[example])).toEqual({
      kind: "awaiting_decision", of_artifact: "assessment", label: "Awaiting your decision on assessment", owner: operator,
    });
  });

  it.each(["awaiting_external", "code_worker_awaiting_external"] as const)("row 10 shows %s while no agent is in flight", (example) => {
    expect(selectUnitHandoff(examples[example])).toEqual({
      kind: "awaiting_external", label: "Waiting on external confirmation", owner: external,
    });
  });

  it("row 11 shows a current failed attempt", () => {
    expect(selectUnitHandoff(examples.failed)).toEqual({ kind: "failed", label: "Failed", owner: operator });
  });

  it("row 12 shows a unit that has not started", () => {
    expect(selectUnitHandoff(examples.not_started)).toEqual({ kind: "not_started", label: "Not started", owner: null });
  });

  it("shows both in-flight agents and preserves their order", () => {
    expectActivities("two_agents",
      { kind: "working", label: "Builder working", owner: builder, is_retry: false },
      { kind: "awaiting_assessment", label: "Awaiting assessment", owner: assessor, is_retry: false },
    );
  });

  it("shows an active unit between attempts as waiting", () => {
    expect(selectUnitHandoff(handoffUnit())).toEqual({ kind: "waiting", label: "Waiting", owner: null });
  });

  it("shows a current pending agent with an unclassified mode and cause as working", () => {
    const attempt = handoffAttempt({ worker: "builder", number: 1, mode: "revise", cause: { kind: "missing" }, status: "pending" });
    expect(selectUnitHandoff(handoffUnit({ attempts: [attempt] }))).toMatchObject({
      kind: "in_flight", activities: [{ kind: "working", label: "Builder working", owner: builder, is_retry: false }],
    });
  });
});

const handoffLines = (handoff: UnitHandoff) => handoff.kind === "in_flight"
  ? handoff.activities.map(({ label, owner }) => ({ label, owner }))
  : [{ label: handoff.label, owner: handoff.owner }];

describe("test matrix", () => {
  it.each([
    ["a", "awaiting_assessment", "Awaiting assessment", assessor],
    ["b", "awaiting_decision", "Awaiting your decision on assessment", operator],
    ["c", "revising_from_feedback", "Revising from feedback", builder],
    ["d", "reassessing", "Reassessing", assessor],
  ] as const)("scenario (%s) shows %s", (_scenario, example, label, owner) => {
    expect(handoffLines(selectUnitHandoff(examples[example]))).toEqual([{ label, owner }]);
  });

  it("scenario (e) waits for merge confirmation after assessment approval, then completes", () => {
    const unit = handoffUnit({ ...examples.awaiting_external, recorded_decisions: [
      handoffDecision({ approved_assessment_revision_id: "assessment:2" }),
    ] });
    expect(handoffLines(selectUnitHandoff(unit))).toEqual([{ label: "Waiting on external confirmation", owner: external }]);
    expect(handoffLines(selectUnitHandoff({ ...unit, status: { kind: "done", outcome: null }, reviews: [] })))
      .toEqual([{ label: "Complete", owner: null }]);
  });
});
