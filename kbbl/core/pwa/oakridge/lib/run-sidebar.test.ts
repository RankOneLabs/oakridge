import { describe, expect, it } from "vitest";
import { artifactId, reviewToGates, unwrap } from "../adapters/core";
import type { ParkedGate } from "../artifact-types";
import { cohortUnits, HANDOFF_EXAMPLES as examples, handoffArtifact, handoffAttempt, handoffDecision, handoffUnit, projectedReview } from "../__fixtures__/read-models";
import type { OperatorUnitView } from "../operator-contracts/projections/unit-view";
import type { RunGatesRead } from "./run-overview";
import { selectReviewStateLabel, selectRunSidebar, selectRunSidebarVisibility, selectRunUnitsRead, selectSessionStatusLabel, selectSidebarArtifactRows } from "./run-sidebar";
import { selectUnitHandoff } from "./unit-handoff";

const attempts = [
  handoffAttempt({ worker: "builder", number: 1, status: "failed", mode: "initial", cause: { kind: "missing" }, is_current: false }),
  handoffAttempt({ worker: "builder", number: 2, status: "running", mode: "initial", cause: { kind: "missing" } }),
];

function sidebar(units: readonly OperatorUnitView[], overrides: Partial<Parameters<typeof selectRunSidebar>[0]> = {}) {
  return selectRunSidebar({
    units: { kind: "loaded", units }, gates: { kind: "loaded", gates: [] },
    archivedSessionIds: new Set(), purgedSessionIds: new Set(), ...overrides,
  });
}

function gate(fields: Partial<ParkedGate> = {}): ParkedGate {
  return {
    id: "gate", gate_type: "artifact_approval", gate_step: null, run_id: "run-1", stage_name: "cohort",
    unit_id: "c1", artifact_revision_id: "build:1", worktree: null, resume_actions: [],
    offered_decisions: [], run_state: "active", actionable: true, ...fields,
  };
}

const actionSids = (view: ReturnType<typeof sidebar>) => view.groups.flatMap((group) =>
  group.rows.filter((row) => row.requires_operator_action).map((row) => row.session_id));

describe("sidebar groups", () => {
  it("gives each cohort member its own group", () => {
    expect(sidebar(cohortUnits(["a", "b", "c"])).groups.map(({ heading }) => heading))
      .toEqual(["cohort · a", "cohort · b", "cohort · c"]);
  });

  it("heads a scalar unit by its stage", () => {
    expect(sidebar([handoffUnit({ stage: "plan", collection_key: null })]).groups.map(({ heading }) => heading)).toEqual(["plan"]);
  });

  it("keeps the group of a unit that has not started and has no sessions", () => {
    expect(sidebar([examples.not_started]).groups).toMatchObject([{ heading: "cohort · c1", handoff: { label: "Not started" }, rows: [] }]);
  });

  it("orders stages by first appearance, then units by their order within the stage", () => {
    const [a, b, c] = cohortUnits(["a", "b", "c"]);
    const groups = sidebar([a, { ...b, stage: "other" }, { ...b, stage: null }, c]).groups;
    expect(groups.map(({ heading }) => heading)).toEqual(["cohort · a", "cohort · c", "other · b"]);
  });

  it("shows the selected handoff for each group", () => {
    const units = Object.values(examples).map((unit, index) => ({ ...unit, unit_id: `unit-${index}` }));
    expect(sidebar(units).groups.map(({ handoff }) => handoff)).toEqual(units.map(selectUnitHandoff));
  });

  it("shows the latest attempt per shared session in each member with distinct row keys", () => {
    const units = cohortUnits(["a", "b"]).map((unit) => ({
      ...unit, attempts: attempts.map((attempt) => ({ ...attempt, unit_id: unit.unit_id, kbbl_session_id: "shared" })),
    }));
    const groups = sidebar(units).groups;
    expect(groups.map(({ rows }) => rows.map(({ session_id, attempt_label }) => [session_id, attempt_label])))
      .toEqual([[["shared", "attempt 2 of 2"]], [["shared", "attempt 2 of 2"]]]);
    expect(groups.flatMap(({ rows }) => rows.map(({ row_key }) => row_key)))
      .toEqual(units.map(({ unit_id }) => JSON.stringify([unit_id, "shared"])));
  });

  it("drops purged sessions without renumbering the surviving worker attempt", () => {
    const third = handoffAttempt({ worker: "builder", number: 3, status: "pending", mode: "initial", cause: { kind: "missing" } });
    const units = [handoffUnit({ attempts: [attempts[0], { ...attempts[1], is_current: false }, third] })];
    expect(sidebar(units, { purgedSessionIds: new Set(["sid-builder-1", "sid-builder-3"]) }).groups[0].rows)
      .toMatchObject([{ session_id: "sid-builder-2", attempt_label: "attempt 2 of 3" }]);
  });

  it("uses the worker's attempt count, including attempts without a session", () => {
    const third = { ...attempts[1], number: 3, kbbl_session_id: null };
    const units = [handoffUnit({ attempts: [...attempts, third, ...examples.awaiting_assessment.attempts.slice(1)] })];
    expect(sidebar(units).groups[0].rows.map((row) => row.attempt_label))
      .toEqual(["attempt 1 of 3", "attempt 2 of 3", "attempt 1 of 1"]);
  });

  it("shows terminal results and uses the heading's activity for in-flight rows", () => {
    const group = sidebar([examples.revising_from_feedback]).groups[0];
    expect(group.rows.map((row) => row.activity)).toMatchObject([
      { kind: "terminal", status: "succeeded" },
      { kind: "in_flight", activity: { label: "Revising from feedback" } },
    ]);
    const activity = group.rows[1].activity;
    if (activity.kind !== "in_flight") throw new Error("expected an in-flight row");
    expect(group.handoff).toEqual({ kind: "in_flight", activities: [activity.activity] });
  });

  it("hides archived rows while keeping headings and numbering", () => {
    const [a, b] = cohortUnits(["a", "b"]);
    const view = sidebar([{ ...a, attempts }, { ...b, attempts: [attempts[0]] }], { archivedSessionIds: new Set(["sid-builder-1"]) });
    const hidden = selectRunSidebarVisibility(view, false);
    const shown = selectRunSidebarVisibility(view, true);
    expect(hidden.archived_count).toBe(2);
    expect(hidden.groups.map(({ heading }) => heading)).toEqual(["cohort · a", "cohort · b"]);
    expect(hidden.groups.map(({ rows }) => rows.map(({ attempt_label }) => attempt_label))).toEqual([["attempt 2 of 2"], []]);
    expect(shown.groups.map(({ rows }) => rows.map(({ attempt_label }) => attempt_label)))
      .toEqual([["attempt 1 of 2", "attempt 2 of 2"], ["attempt 1 of 1"]]);
  });
});

describe("sidebar reads", () => {
  it("keeps units from a successful read when a later poll fails", () => {
    const units = cohortUnits(["a"]);
    expect(selectRunUnitsRead({ units, is_pending: false, is_error: true })).toEqual({ kind: "loaded", units });
  });

  it("marks the units list unknown after an unsuccessful initial read even if gates loaded", () => {
    const units = selectRunUnitsRead({ units: undefined, is_pending: false, is_error: true });
    expect(units).toEqual({ kind: "unavailable" });
    expect(sidebar([], { units })).toEqual({ groups: [], is_session_list_known: false, is_action_state_known: true });
  });

  it("marks a pending read as unknown", () => {
    const units = selectRunUnitsRead({ units: undefined, is_pending: true, is_error: false });
    expect(units).toEqual({ kind: "pending" });
    expect(sidebar([], { units }).is_session_list_known).toBe(false);
  });

  it("reports a genuinely empty run as known and empty", () => {
    expect(sidebar([])).toEqual({ groups: [], is_session_list_known: true, is_action_state_known: true });
  });
});

describe("sidebar needs-you markers", () => {
  const units = [handoffUnit({ attempts }), { ...cohortUnits(["c2"])[0], attempts: [attempts[0]] }];
  it("marks the exact session for an actionable gate even if it is superseded", () => {
    const view = sidebar(units, { gates: { kind: "loaded", gates: [gate({ session_id: "sid-builder-1" })] } });
    expect(actionSids(view)).toEqual(["sid-builder-1"]);
  });

  it("marks the current attempt of the right unit when a gate has no session", () => {
    const view = sidebar(units, { gates: { kind: "loaded", gates: [gate(), gate({ unit_id: "c2", actionable: false })] } });
    expect(view.is_action_state_known).toBe(true);
    expect(actionSids(view)).toEqual(["sid-builder-2"]);
  });

  it("tells the sidebar its action markers are unknown rather than absent", () => {
    const view = sidebar(units, { gates: { kind: "unavailable" } });
    expect(view.is_action_state_known).toBe(false);
    expect(actionSids(view)).toEqual([]);
  });

  function withReviewGates(unit: OperatorUnitView) {
    const gates: RunGatesRead = { kind: "loaded", gates: unwrap("sidebar fixture", reviewToGates(unit)) };
    return sidebar([unit], { gates });
  }

  it("marks the assessor session as needing the operator when its assessment is published", () => {
    const unit = handoffUnit({
      attempts: examples.awaiting_assessment.attempts.map((attempt) => ({ ...attempt, status: "succeeded" })),
      reviews: [projectedReview({ ...examples.awaiting_decision.reviews[0], producer_workers: ["assessor"] }, [])],
    });
    expect(actionSids(withReviewGates(unit))).toEqual(["sid-assessor-1"]);
  });

  it.each([
    ["merge_confirmation", "a cohort merge confirmation"],
    ["pr_closed", "a closed pull request that needs replacement"],
  ] as const)("marks the builder session for %s (%s)", (review, _scenario) => {
    const unit = handoffUnit({
      attempts: [{ ...attempts[1], status: "succeeded" }],
      reviews: [projectedReview({ review, of_artifact: "pr", reviewed_revision_id: "pr:1", confirms: "merge", producer_workers: ["builder"] }, [])],
    });
    expect(withReviewGates(unit).groups[0].rows[0]?.requires_operator_action).toBe(true);
  });
});

it.each([
  ["prompting", "running"], ["idle", "idle"], ["ended", "ended"], ["failed", "failed"],
  ["fenced", "fenced"], ["provisioning", "provisioning"], ["unknown", "unknown"], [null, null],
] as const)("formats session status %s as %s", (status, label) => {
  expect(selectSessionStatusLabel(status)).toBe(label);
});

describe("sidebar artifacts", () => {
  const unit = handoffUnit({ attempts: [{ ...attempts[1], status: "succeeded" }] });
  const artifact = { ...handoffArtifact({ unit, artifact_key: "build_result", number: 3, kind: "record", attempt_id: attempts[1].id }), revision_count: 2 };
  const decision = handoffDecision({ target_revision_id: "build_result:3", effect_target_revision_id: "build_result:3" });

  it("uses the latest number and review over an approval of an earlier revision", () => {
    const rows = selectSidebarArtifactRows([{
      ...unit, artifacts: [artifact],
      reviews: [projectedReview({ review: "build_review", of_artifact: "build_result", reviewed_revision_id: "build_result:3" }, [])],
      recorded_decisions: [{ ...decision, target_revision_id: "build_result:2" }],
    }]);
    expect(rows).toMatchObject([{ artifact_id: artifactId(artifact), revision_number: 3, review_state: "in_review" }]);
    expect(selectReviewStateLabel(rows[0].review_state)).toBe("in review");
  });

  it.each([
    [[], "draft"], [[decision], "approved"], [[{ ...decision, effect: "request_changes" }], "rejected"],
  ] as const)("uses recorded decisions to derive %s as %s", (recorded_decisions, state) => {
    const [row] = selectSidebarArtifactRows([{ ...unit, artifacts: [artifact], recorded_decisions }]);
    expect(row.review_state).toBe(state);
    expect(selectReviewStateLabel(row.review_state)).toBe(state);
  });

  it("recognizes approval of an assessment through a decision on its subject", () => {
    const assessment = handoffArtifact({ unit, artifact_key: "assessment", number: 2, kind: "record" });
    const [row] = selectSidebarArtifactRows([{ ...unit, artifacts: [assessment],
      recorded_decisions: [{ ...decision, approved_assessment_revision_id: "assessment:2" }],
    }]);
    expect(row.review_state).toBe("approved");
  });

  it("excludes hidden artifacts, unreleased artifacts, and artifacts in unstaged units", () => {
    expect(selectSidebarArtifactRows([
      { ...unit, stage: null, artifacts: [artifact] },
      { ...unit, artifacts: [{ ...artifact, kind: "status_record" }, { ...artifact, latest_revision: null }] },
    ])).toEqual([]);
  });
});
