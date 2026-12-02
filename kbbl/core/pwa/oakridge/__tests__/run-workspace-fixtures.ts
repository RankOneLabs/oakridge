// Run, session and gate fixtures for the run workspace wiring tests.
import { QueryClient } from "@tanstack/react-query";
import { json } from "./run-pane-fixtures";
import sample from "../__fixtures__/v2-adapter-sample.json";
import { artifactId } from "../adapters/core";
import { handoffArtifact, handoffAttempt, handoffDecision, handoffUnit, projectedReview } from "../__fixtures__/read-models";
import type { OperatorUnitView } from "../operator-contracts/projections/unit-view";
import type { ArtifactDetail, ParkedGate } from "../artifact-types";
import type { RunDetail, RunSessionAttempt } from "../run-types";

const planUnit = handoffUnit({ unit_id: "run-1/plan", unit_key: "plan", label: "plan", stage: "plan", collection_key: null,
  workers: [{ key: "planner", label: "Planner", kind: "agent" }], status: { kind: "done", outcome: null }, is_terminal: true,
  attempts: [handoffAttempt({ id: "wo-plan", unit_id: "run-1/plan", worker: "planner", number: 1, status: "succeeded", mode: "initial",
    cause: { kind: "missing" }, kbbl_session_id: "sid-plan" })] });
const buildUnit = handoffUnit({ unit_id: "run-1/build/c1", stage: "build", attempts: [
  handoffAttempt({ id: "wo-0", unit_id: "run-1/build/c1", worker: "builder", number: 1, status: "failed", mode: "initial",
    cause: { kind: "missing" }, kbbl_session_id: "sid-c1-prior", is_current: false }),
  handoffAttempt({ id: "wo-1", unit_id: "run-1/build/c1", worker: "builder", number: 2, status: "running", mode: "initial",
    cause: { kind: "missing" }, kbbl_session_id: "sid-c1" }),
] });
const planArtifact = handoffArtifact({ unit: planUnit, artifact_key: "plan", number: 1, kind: "document" });
const buildArtifact = handoffArtifact({ unit: buildUnit, artifact_key: "build_result", number: 2, kind: "record", attempt_id: "wo-1" });
export const PLAN_ARTIFACT_ID = artifactId(planArtifact);
export const BUILD_ARTIFACT_ID = artifactId(buildArtifact);
export const UNITS: OperatorUnitView[] = [
  { ...planUnit, artifacts: [planArtifact], recorded_decisions: [handoffDecision({
    id: "plan-approval", review: "plan_review", reviewed_revision_id: "plan:1",
    target_revision_id: "plan:1", effect_target_revision_id: "plan:1",
  })] },
  { ...buildUnit, artifacts: [buildArtifact] },
];

const updatedBuild: OperatorUnitView = {
  ...UNITS[1],
  attempts: buildUnit.attempts.map((attempt) => attempt.is_current ? { ...attempt, status: "succeeded" as const } : attempt),
  artifacts: [handoffArtifact({ unit: buildUnit, artifact_key: "build_result", number: 3, kind: "record" })],
  reviews: [projectedReview({ review: "build_review", of_artifact: "build_result", reviewed_revision_id: "build_result:3" }, [])],
};
export const UPDATED_UNITS: OperatorUnitView[] = [UNITS[0], updatedBuild];

export const BUILD_ARTIFACT: ArtifactDetail = {
  id: BUILD_ARTIFACT_ID, run_id: "run-1", type_id: "build.build_result", component_id: null,
  capabilities: null, anchor_schema: null, producing_stage: "build",
  revisions: [
    { id: "build_result:1", status: "rejected", created_at: "2026-11-19", body: {}, validation: null },
    { id: "build_result:2", status: "draft", created_at: "2026-11-20", body: {}, validation: null },
  ],
};

export const RUN: RunDetail = {
  id: "run-1",
  title: "Ship the run command center",
  repository_keys: ["oakridge"],
  workflow_name: "dev_flow_v2",
  status: "parked",
  is_stuck: false,
  parked_count: 2,
  updated_at: "2026-09-01T10:00:00Z",
  stages: [
    {
      stage_instance_id: "si-plan",
      name: "plan",
      type: "delegated_session",
      status: "complete",
      artifacts: [{ id: PLAN_ARTIFACT_ID, type_id: "planning.plan", version: 1, created_at: "2026-09-01T08:00:00Z" }],
      delegated_kbbl_sid: "sid-plan",
      worktree: null,
    },
    {
      stage_instance_id: "si-build",
      name: "build",
      type: "delegated_session",
      status: "running",
      artifacts: [{ id: BUILD_ARTIFACT_ID, type_id: "cohort.build_result", artifact_kind: "record", version: 2, created_at: "2026-09-01T09:00:00Z" }],
      delegated_kbbl_sid: null,
      worktree: null,
      units: [{ unit_id: "c1", sid: "sid-c1", worktree: null, status: "running", gate: null, is_retryable: false }],
    },
  ],
};

export const SESSIONS: RunSessionAttempt[] = [
  { work_order_id: "wo-plan", session_id: "sid-plan", stage_instance_id: "si-plan", stage_key: "plan", unit_id: "plan",
    reason: "initial", work_order_state: "completed", created_at: "2026-09-01T07:00:00Z", completed_at: "2026-09-01T07:30:00Z",
    executor_health_kind: null, cleanup_state: "complete" },
  // Only the attempt list knows this one: a unit's `sid` on the run is its
  // current attempt, so a superseded attempt's transcript is reachable from
  // nowhere else. It is the case that tells whether the list was read at all.
  {
    work_order_id: "wo-0",
    session_id: "sid-c1-prior",
    stage_instance_id: "si-build",
    stage_key: "build",
    unit_id: "c1",
    reason: "initial",
    work_order_state: "abandoned",
    created_at: "2026-09-01T08:00:00Z",
    completed_at: "2026-09-01T08:20:00Z",
    executor_health_kind: null,
    cleanup_state: "complete",
  },
  {
    work_order_id: "wo-1",
    session_id: "sid-c1",
    stage_instance_id: "si-build",
    stage_key: "build",
    unit_id: "c1",
    reason: "initial",
    work_order_state: "started",
    created_at: "2026-09-01T09:00:00Z",
    completed_at: null,
    executor_health_kind: null,
    cleanup_state: "pending",
  },
];

export const GATES: ParkedGate[] = [
  {
    id: "gate-1",
    gate_type: "artifact_review",
    gate_step: null,
    run_id: "run-1",
    stage_name: "build",
    unit_id: "c1",
    artifact_revision_id: "rev-1",
    worktree: null,
    resume_actions: ["approve", "reject"],
    offered_decisions: ["approve", "reject"],
    run_state: "active",
    actionable: true,
  },
];

export type FailedRead = "sessions" | "gates" | null;

type FetchHandler = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export function makeWorkspaceClient(failedRead: FailedRead = null, seedUnits = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  for (const run of [RUN, { ...RUN, id: "run-2" }]) {
    client.setQueryData(["oakridge", "run", run.id], run);
    if (failedRead !== "sessions") client.setQueryData(["oakridge", "run", run.id, "sessions"], SESSIONS);
    if (failedRead !== "sessions" && seedUnits) client.setQueryData(["oakridge", "run", run.id, "units"], UNITS);
    if (failedRead !== "gates") client.setQueryData(["oakridge", "run", run.id, "gates"], GATES);
  }
  client.setQueryData(["oakridge", "artifact", PLAN_ARTIFACT_ID], { id: PLAN_ARTIFACT_ID, run_id: RUN.id, type_id: "planning.plan", revisions: [] });
  return client;
}

export const makeWorkspaceFetch = (readUnits = () => UNITS): FetchHandler =>
  async (input: RequestInfo | URL) => {
    const url = String(input);
    if (/\/units(?:\?|$)/.test(url)) return json(readUnits());
    if (url.includes("/gates")) return json(GATES);
    if (url.includes("/sessions")) return json(SESSIONS);
    if (url.includes("/runs/")) return json({ ...sample.run, run_id: RUN.id, pr_integration: null });
    return json([]);
  };
