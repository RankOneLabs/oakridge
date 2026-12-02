import type { OperatorAttemptView, OperatorUnitView } from "../operator-contracts/projections/unit-view";

export type HandoffOwner =
  | { kind: "operator" }
  | { kind: "worker"; worker_key: string; label: string }
  | { kind: "external" };

export type AgentActivityKind =
  | "working"
  | "awaiting_assessment"
  | "revising_from_feedback"
  | "revising_changes_requested"
  | "reassessing";

export interface AttemptActivity {
  kind: AgentActivityKind;
  label: string;
  owner: Extract<HandoffOwner, { kind: "worker" }>;
  is_retry: boolean;
  attempt_id: string;
}

export type UnitHandoff =
  | { kind: "stalled"; label: "Stalled"; owner: { kind: "operator" } }
  | { kind: "complete"; label: "Complete"; owner: null }
  | { kind: "cancelled"; label: "Cancelled"; owner: null }
  | { kind: "in_flight"; activities: readonly [AttemptActivity, ...AttemptActivity[]] }
  | { kind: "awaiting_decision"; of_artifact: string; label: string; owner: { kind: "operator" } }
  | { kind: "awaiting_external"; label: "Waiting on external confirmation"; owner: { kind: "external" } }
  | { kind: "failed"; label: "Failed"; owner: { kind: "operator" } }
  | { kind: "not_started"; label: "Not started"; owner: null }
  | { kind: "waiting"; label: "Waiting"; owner: null };

export const selectWorkerLabel = (unit: OperatorUnitView, worker_key: string): string =>
  unit.workers.find((worker) => worker.key === worker_key)?.label ?? worker_key;

const isAttemptInFlight = (attempt: OperatorAttemptView): boolean =>
  attempt.status === "pending" || attempt.status === "running";

function selectActivityKind({ mode, cause }: OperatorAttemptView): AgentActivityKind {
  if (cause.kind === "retry") {
    switch (cause.mode.kind) {
      case "initial": return "working";
      case "revise": return "revising_changes_requested";
      case "review": return "awaiting_assessment";
    }
  }
  if (mode === "revise" && cause.kind === "assignment_round") return "revising_from_feedback";
  if (mode === "review" && cause.kind === "review_of") return "awaiting_assessment";
  if (mode === "revise" && cause.kind === "changes_requested") return "revising_changes_requested";
  if (mode === "review" && cause.kind === "reassessment") return "reassessing";
  return "working";
}

const ACTIVITY_LABELS: Record<Exclude<AgentActivityKind, "working">, string> = {
  awaiting_assessment: "Awaiting assessment",
  revising_from_feedback: "Revising from feedback",
  revising_changes_requested: "Revising — changes requested",
  reassessing: "Reassessing",
};

export function selectAttemptActivity(unit: OperatorUnitView, attempt: OperatorAttemptView): AttemptActivity {
  const workerLabel = selectWorkerLabel(unit, attempt.worker);
  const kind = selectActivityKind(attempt);
  const { cause } = attempt;
  return {
    kind,
    label: kind === "working" ? `${workerLabel} working` : ACTIVITY_LABELS[kind],
    owner: { kind: "worker", worker_key: attempt.worker, label: workerLabel },
    is_retry: cause.kind === "retry"
      || (kind === "revising_from_feedback" && cause.kind === "assignment_round" && Boolean(cause.retry)),
    attempt_id: attempt.id,
  };
}

export const selectActivityLabel = (activity: AttemptActivity): string =>
  activity.is_retry ? `${activity.label} (retry)` : activity.label;

export function selectUnitHandoff(unit: OperatorUnitView): UnitHandoff {
  if (unit.attention?.kind === "stalled") return { kind: "stalled", label: "Stalled", owner: { kind: "operator" } };
  if (unit.status.kind === "done") return { kind: "complete", label: "Complete", owner: null };
  if (unit.status.kind === "cancelled") return { kind: "cancelled", label: "Cancelled", owner: null };

  const agentKeys = new Set(unit.workers.filter((worker) => worker.kind === "agent").map((worker) => worker.key));
  const [first, ...rest] = unit.attempts.filter(
    (attempt) => attempt.is_current && isAttemptInFlight(attempt) && agentKeys.has(attempt.worker),
  );
  if (first !== undefined) {
    return { kind: "in_flight", activities: [selectAttemptActivity(unit, first), ...rest.map((attempt) => selectAttemptActivity(unit, attempt))] };
  }

  const operatorReview = unit.reviews.find((review) => review.wait === "operator");
  if (operatorReview !== undefined) {
    const { of_artifact } = operatorReview;
    return { kind: "awaiting_decision", of_artifact, label: `Awaiting your decision on ${of_artifact}`, owner: { kind: "operator" } };
  }
  if (unit.reviews.some((review) => review.wait === "external")) {
    return { kind: "awaiting_external", label: "Waiting on external confirmation", owner: { kind: "external" } };
  }
  if (unit.attempts.some((attempt) => attempt.is_current && attempt.status === "failed")) {
    return { kind: "failed", label: "Failed", owner: { kind: "operator" } };
  }
  if (unit.status.kind === "not_started") return { kind: "not_started", label: "Not started", owner: null };
  return { kind: "waiting", label: "Waiting", owner: null };
}
