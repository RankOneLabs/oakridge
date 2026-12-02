import { CURRENT_ASSESSMENT } from "./current-assessments";
import type { OperatorJsonValue } from "../operator-contracts/domain/primitives";
import specBody from "./current-spec.json";
import currentParked from "./parked-blocker-unit.json";
import currentBrief from "./current-brief.json";
import type { OperatorRunView } from "../operator-contracts/projections/run-view";
import type { OperatorArtifactView, OperatorAttemptView, OperatorDecisionDefinition, OperatorOpenReview, OperatorProjectedWorker, OperatorRevisionDecision, OperatorUnitView } from "../operator-contracts/projections/unit-view";
import sample from "./v2-adapter-sample.json";

export const sampleRun = sample.run as unknown as OperatorRunView;
export const sampleUnits = sample.units as unknown as OperatorUnitView[];
export const sampleCohort: OperatorUnitView = (() => {
  const selected = sampleUnits.find((unit) => unit.stage === "cohort" && unit.decisions.some((decision) => decision.submit.kind === "review"));
  if (!selected) throw new Error("captured fixture lacks a cohort review");
  return selected;
})();

/** A stalled cohort unit for retry behavior tests. Keep read-model construction
 * here so tests consume the same named fixture boundary as other v2 views. */
export function retryUnit(unitId: string): OperatorUnitView {
  return {
    input_provenance: { status: "unresolved" }, unit_id: `run-1/unit/${unitId}`, run_id: "run-1", unit_key: unitId, label: unitId,
    stage: "cohort", collection_key: unitId, input: {}, depends_on: [], status: { kind: "active" }, outcome: null,
    is_terminal: false, attention: { kind: "stalled", detail: "worker failed", failure_code: null }, attempts: [], artifacts: [],
    decisions: [{ key: "retry:builder", label: "Retry builder", payload_schema: "{}", operation: "plain", assessment: null, fields: [], submit: { kind: "retry", worker: "builder" } }],
    recorded_decisions: [], reviews: [], workers: [],
  };
}

export function withUnitFields(unit: OperatorUnitView, fields: Partial<OperatorUnitView>): OperatorUnitView {
  return { ...unit, ...fields };
}

export function projectedReview(
  review: Omit<OperatorOpenReview, "decisions" | "wait" | "confirms" | "failure_code" | "producer_workers">
    & Partial<Pick<OperatorOpenReview, "wait" | "confirms" | "failure_code" | "producer_workers">>,
  decisions: readonly OperatorDecisionDefinition[],
): OperatorOpenReview {
  return {
    wait: "operator", confirms: null, failure_code: null, producer_workers: [], ...review,
    decisions: decisions.flatMap(({ label, operation, submit }) => submit.kind === "review" && submit.review === review.review ? [{
      key: submit.decision, label, operation, effect: submit.effect, on_artifact: review.of_artifact,
      target_revision_id: submit.target_revision_id,
    }] : []),
  };
}

/** Mirrors the engine's implicit blocker_review operator contract. */
export function blockerUnit(): OperatorUnitView {
  const decisions: OperatorDecisionDefinition[] = Object.entries({ clarify: "Clarify", discuss: "Discuss", override: "Override" }).map(([decision, label]) => ({ key: decision, label,
      is_available: true, disabled_reason: null, payload_schema: "{answer: text}", operation: "plain", assessment: null, fields: [{ key: "answer", label: "Answer" }],
      submit: { kind: "review", review: "blocker_review", decision, effect: "request_changes", target_revision_id: "blocker-revision" } }));
  return { ...sampleCohort, run_id: "run-1", unit_id: "unit-a", artifacts: [], decisions,
    reviews: [projectedReview({ review: "blocker_review", of_artifact: "blocker", reviewed_revision_id: "blocker-revision" }, decisions)] };
}

/** The parked blocker fixture moved to another brief unit, with its blocker_review decisions aimed at that unit's blocker revision. */
export function parkedBlockerUnitFor(key: string): OperatorUnitView {
  const unit = currentParked as unknown as OperatorUnitView;
  const revision_id = `run/brief/${key}:blocker:1`;
  return { ...unit, unit_id: `run/brief/${key}`, collection_key: key,
    decisions: unit.decisions.map((decision) => decision.submit.kind === "review" ? { ...decision, submit: { ...decision.submit, target_revision_id: revision_id } } : decision),
    reviews: unit.reviews.map((review) => ({ ...review, reviewed_revision_id: revision_id,
      decisions: review.decisions.map((decision) => ({ ...decision, target_revision_id: revision_id })) })),
  };
}

/** A real implementation handoff has cohort/brief inputs, not a writer assignment. */
export function currentParkedCohort(): OperatorUnitView {
  const unit = currentParked as unknown as OperatorUnitView;
  return { ...unit, stage: "cohort", input: { cohort: currentParked.input.assignment.cohort, brief: currentBrief },
    decisions: unit.decisions.map((decision) => ({ ...decision,
      is_available: decision.key !== "override", disabled_reason: decision.key === "override" ? "Open blocking findings" : null,
    })) };
}

export function canonicalSpecUnit(): OperatorUnitView {
  const unit = currentParked as unknown as OperatorUnitView;
  return { ...unit, input: {}, artifacts: [{ run_id: "run", unit_id: unit.unit_id, artifact_key: "spec", schema: "spec_body", kind: "document", view: "specification", is_reviewable: true, has_assessment_operations: false, is_editable: false, revision_count: 1, latest_revision: { id: "spec:1", run_id: "run", unit_id: unit.unit_id, artifact_key: "spec", artifact_schema_version: "fixture-spec-v1", body: specBody, predecessor_id: null, subject_id: null, attempt_id: null, number: 1, created_at: "2026-11-17" } as OperatorUnitView["artifacts"][number]["latest_revision"] }], recorded_decisions: [{ id: "approve:1", decision_id: "approve:1", actor: null, reviewed_revision_id: "spec:1", approved_assessment_revision_id: null, effect_target_revision_id: "spec:1", review: "spec_review", decision: "approve", effect: "approve", target_revision_id: "spec:1", payload: {}, created_at: "2026-11-17" }] };
}

/** Current assessment with the core's production build-result redirection. */
export function currentAdjudicationUnit(): OperatorUnitView {
  const unit_id = "run/cohort";
  const revision = { id: "assessment:1", run_id: "run", unit_id, artifact_key: "assessment", number: 1,
    artifact_schema_version: "fixture-assessment-v1", attempt_id: null,
    body: JSON.parse(JSON.stringify(CURRENT_ASSESSMENT)) as OperatorJsonValue, predecessor_id: null, subject_id: "build:1", created_at: "2026-11-18T00:00:00Z" };
  const artifact = { run_id: "run", unit_id, artifact_key: "assessment", schema: "assessment_body", kind: "assessment" as const, view: "assessment", is_reviewable: true, has_assessment_operations: true, is_editable: true, revision_count: 1, latest_revision: revision };
  const decisions: OperatorDecisionDefinition[] = ["accept", "request_build_changes"].map(decision => ({
    key: decision, label: decision, payload_schema: "{}", operation: decision === "accept" ? "approve_assessment" as const : "dispatch_feedback" as const, assessment: "assessment", fields: [], submit: { kind: "review", review: "assessment_review", decision,
      target_revision_id: decision === "accept" ? "assessment:1" : "build:1", effect: decision === "accept" ? "approve" : "request_changes" },
  }));
  return { ...canonicalSpecUnit(), run_id: "run", unit_id, stage: "cohort", artifacts: [artifact], recorded_decisions: [], decisions,
    reviews: [projectedReview({ review: "assessment_review", of_artifact: "assessment", reviewed_revision_id: revision.id }, decisions)] };
}

export const HANDOFF_WORKERS: OperatorProjectedWorker[] = [
  { key: "builder", label: "Builder", kind: "agent" },
  { key: "assessor", label: "Assessor", kind: "agent" },
  { key: "pr_watch", label: "PR watch", kind: "code" },
];

export function handoffAttempt(
  fields: Pick<OperatorAttemptView, "worker" | "number" | "status" | "mode" | "cause"> & Partial<OperatorAttemptView>,
): OperatorAttemptView {
  const { worker, number } = fields;
  return {
    id: `${worker}:${number}`, unit_id: "run-1/cohort/c1", failure: null, intent: null,
    kbbl_session_id: `sid-${worker}-${number}`, created_at: `2026-11-20T0${number}:00:00Z`, is_current: true,
    ...fields,
  };
}

export function handoffUnit(fields: Partial<OperatorUnitView> = {}): OperatorUnitView {
  return {
    unit_id: "run-1/cohort/c1", run_id: "run-1", unit_key: "c1", label: "c1", stage: "cohort", collection_key: "c1",
    input: {}, input_provenance: { status: "unresolved" }, depends_on: [], status: { kind: "active" }, outcome: null,
    is_terminal: false, attention: null, decisions: [], reviews: [], workers: HANDOFF_WORKERS,
    recorded_decisions: [], attempts: [], artifacts: [], ...fields,
  };
}

const builderWorking = handoffAttempt({ worker: "builder", number: 1, status: "running", mode: "initial", cause: { kind: "missing" } });
const assessorReviewing = handoffAttempt({ worker: "assessor", number: 1, status: "running", mode: "review", cause: { kind: "review_of", revision: "build:1" } });
const watchingPr = handoffAttempt({ worker: "pr_watch", number: 1, status: "running", mode: "initial", cause: { kind: "periodic", inputs: "i1" } });
const assessmentReview = projectedReview({ review: "assessment_review", of_artifact: "assessment", reviewed_revision_id: "assessment:1" }, []);
const mergeReview = projectedReview({ review: "merge_review", of_artifact: "pr", reviewed_revision_id: "pr:1", wait: "external", confirms: "merge" }, []);

function retryExample(mode: OperatorAttemptView["mode"]): OperatorUnitView {
  return handoffUnit({ attempts: [handoffAttempt({ ...builderWorking, mode, cause: { kind: "retry", event: "e1", mode: { kind: mode } } })] });
}

export const HANDOFF_EXAMPLES = {
  stalled: handoffUnit({ attention: { kind: "stalled", detail: "builder failed", failure_code: null }, attempts: [builderWorking] }),
  complete: handoffUnit({ status: { kind: "done", outcome: null } }),
  cancelled: handoffUnit({ status: { kind: "cancelled" } }),
  working: handoffUnit({ attempts: [builderWorking] }),
  awaiting_assessment: handoffUnit({ attempts: [{ ...builderWorking, status: "succeeded" }, assessorReviewing] }),
  revising_from_feedback: handoffUnit({ attempts: [
    { ...assessorReviewing, status: "succeeded" },
    handoffAttempt({ worker: "builder", number: 2, status: "running", mode: "revise", cause: { kind: "assignment_round", round: "round-1" } }),
  ] }),
  revising_changes_requested: handoffUnit({ attempts: [
    handoffAttempt({ worker: "builder", number: 2, status: "running", mode: "revise", cause: { kind: "changes_requested", decision: "d1" } }),
  ] }),
  reassessing: handoffUnit({ attempts: [
    handoffAttempt({ worker: "assessor", number: 2, status: "running", mode: "review", cause: { kind: "reassessment", round: "round-1" } }),
  ] }),
  retry_initial: retryExample("initial"),
  retry_revise: retryExample("revise"),
  retry_review: retryExample("review"),
  retry_assignment_round: handoffUnit({ attempts: [
    handoffAttempt({ worker: "builder", number: 2, status: "running", mode: "revise", cause: { kind: "assignment_round", round: "round-1", retry: "e2" } }),
  ] }),
  awaiting_decision: handoffUnit({ reviews: [assessmentReview] }),
  awaiting_external: handoffUnit({ reviews: [mergeReview] }),
  code_worker_awaiting_decision: handoffUnit({ reviews: [assessmentReview], attempts: [watchingPr] }),
  code_worker_awaiting_external: handoffUnit({ reviews: [mergeReview], attempts: [watchingPr] }),
  failed: handoffUnit({ attempts: [{ ...builderWorking, status: "failed" }] }),
  not_started: handoffUnit({ status: { kind: "not_started" } }),
  two_agents: handoffUnit({ attempts: [builderWorking, assessorReviewing] }),
} satisfies Record<string, OperatorUnitView>;

export function cohortUnits(keys: readonly string[]): OperatorUnitView[] {
  return keys.map((key) => handoffUnit({ unit_id: `run-1/cohort/${key}`, unit_key: key, collection_key: key, label: key }));
}

export function handoffDecision(fields: Partial<OperatorRevisionDecision> = {}): OperatorRevisionDecision {
  return {
    id: "d1", decision_id: "d1", actor: null, reviewed_revision_id: "assessment:2",
    approved_assessment_revision_id: null, effect_target_revision_id: "assessment:2", target_revision_id: "assessment:2",
    review: "assessment_review", decision: "approve", effect: "approve", payload: {}, created_at: "2026-11-20",
    ...fields,
  };
}

interface HandoffArtifactInput {
  unit: OperatorUnitView;
  artifact_key: string;
  number: number;
  kind: OperatorArtifactView["kind"];
  attempt_id?: string;
}

export function handoffArtifact({ unit, artifact_key, number, kind, attempt_id }: HandoffArtifactInput): OperatorArtifactView {
  const identity = { run_id: unit.run_id, unit_id: unit.unit_id, artifact_key };
  return {
    ...identity, view: artifact_key, kind, schema: artifact_key, is_reviewable: true,
    has_assessment_operations: false, is_editable: false, revision_count: number,
    latest_revision: {
      ...identity, id: `${artifact_key}:${number}`, artifact_schema_version: null, attempt_id: attempt_id ?? null,
      number, body: {}, predecessor_id: null, subject_id: null, created_at: "2026-11-20",
    },
  };
}
