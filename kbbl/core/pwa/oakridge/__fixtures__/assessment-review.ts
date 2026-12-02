import type { QueryClient } from "@tanstack/react-query";
import { itemStatus, supportQuestion } from "./grading";
import currentBrief from "./current-brief.json";
import { compositeId } from "../adapters/core";
import type { ArtifactDetail, ArtifactRevision, ParkedGate } from "../artifact-types";
import type { OperatorAssignmentProgress } from "../operator-contracts/core-client/core-types";
import type { OperatorAssessmentRead } from "../operator-contracts/projections/assessment-status";
import type { OperatorUnitHistory } from "../operator-contracts/projections/history-view";
import type { OperatorSchema } from "../operator-contracts/projections/schema-view";
import type { OperatorDecisionDefinition, OperatorRevisionDecision } from "../operator-contracts/projections/unit-view";
import type { OperatorRecordedFeedbackDisposition } from "../operator-contracts/storage/read-store";
import { CURRENT_ASSESSMENT } from "./current-assessments";
import projectedSchemas from "./development-projected-schemas.json";

const address = { kind: "artifact", runId: "run-1", unitId: "run-1/cohort" } as const;
export const assessmentArtifactId = compositeId({ ...address, name: "assessment" });
export const assessmentRevision = (revision: number): ArtifactRevision => ({
  id: compositeId({ ...address, name: `assessment:assessment:${revision}` }),
  status: "draft", created_at: "2026-07-01T09:00:00Z", subject_revision_id: "build:1",
  body: { ...CURRENT_ASSESSMENT, proposals: [{
    key: "p1", instruction: "Fix the regression", citation: { revision_id: "build:1", pointer: "/files/regression.ts" },
  }] },
  validation: null,
});

export function assessmentArtifact(
  revisions: ArtifactRevision[] = [assessmentRevision(1)], decisions: readonly OperatorRevisionDecision[] = [],
): ArtifactDetail {
  return {
    id: assessmentArtifactId, run_id: address.runId, producing_stage: "cohort",
    type_id: "cohort.assessment", component_id: "assessment", schema: "assessment_body",
    capabilities: null, anchor_schema: null, revisions, assessment_decisions: decisions,
    projected_schemas: projectedSchemas as OperatorSchema[],
    has_assessment_operations: true,
    proposal_paths: [[{ kind: "field", value: "proposals" }, { kind: "each" }]],
    projected_workers: [{ key: "builder", label: "Builder", kind: "agent" }, { key: "assessor", label: "Assessor", kind: "agent" }],
  };
}

export function feedbackAssignment(
  progress: OperatorAssignmentProgress, assignment = "a1",
): OperatorAssessmentRead["items"][number]["assignments"][number] {
  return { assignment, current_round: "round-1", recipient: "builder", progress };
}

export function assessmentStatus(overrides: Partial<OperatorAssessmentRead> = {}): OperatorAssessmentRead {
  return {
    assessment_artifact: "assessment", assessment_revision: "assessment:1", unit: address.unitId,
    approval: { kind: "pending" }, unresolved_proposals: ["p1"], items: [{ item: "p1", assignments: [] }],
    item_sources: [{ item: "p1", origin: "proposal", proposal_key: "p1", instruction: "Recorded instruction" }],
    ...overrides,
  };
}

export function dispatchedStatus(progress: OperatorAssignmentProgress, recipients: readonly string[] = ["builder"]): OperatorAssessmentRead {
  const assignments = recipients.map((recipient, index) => ({ ...feedbackAssignment(progress, `a${index + 1}`), recipient }));
  return assessmentStatus({ unresolved_proposals: [], items: [{ item: "p1", assignments }] });
}

export function reassessmentStatus(progress: OperatorAssignmentProgress): OperatorAssessmentRead {
  return {
    ...dispatchedStatus(progress), assessment_revision: "assessment:2",
    item_sources: [{ item: "p1", origin: "proposal", proposal_key: null, instruction: "Carry over this correction" }],
  };
}

export const progressLabels = [
  ["awaiting_update", "Awaiting builder update"],
  ["awaiting_verification", "Awaiting assessor verification"],
  ["returned_for_update", "Returned for update"],
  ["assessor_verified", "Verified by assessor"],
  ["accepted_by_operator", "Accepted by operator"],
] as const satisfies readonly (readonly [OperatorAssignmentProgress, string])[];

interface AssessmentDecisionFixture {
  readonly key: string;
  readonly label: string;
  readonly operation: OperatorDecisionDefinition["operation"];
  readonly effect: "approve" | "request_changes";
  readonly target: string;
}

function decisionDefinition({ key, label, operation, effect, target }: AssessmentDecisionFixture): OperatorDecisionDefinition {
  return {
    key, label, operation, payload_schema: "{}", assessment: "assessment", fields: [],
    submit: { kind: "review", review: "assessment_review", decision: key, effect, target_revision_id: target },
  };
}

export const approveAssessment = decisionDefinition({
  key: "accept", label: "Accept", operation: "approve_assessment", effect: "approve", target: "assessment:1",
});
export const dispatchFeedback = decisionDefinition({
  key: "dispatch", label: "Send feedback to builder", operation: "dispatch_feedback", effect: "request_changes", target: "build:1",
});
export const directCorrection = decisionDefinition({
  key: "correct", label: "Send direct correction", operation: "direct_correction", effect: "request_changes", target: "assessment:2",
});
export const requestAssessmentChanges = decisionDefinition({
  key: "request_assessment_changes", label: "Request assessment changes", operation: "plain", effect: "request_changes", target: "assessment:1",
});

export const withheldApproval = { ...approveAssessment, is_available: false, disabled_reason: "Decide every proposal first." };
export const withheldDispatch = { ...dispatchFeedback, is_available: false, disabled_reason: "Builder update still pending." };

export function assessmentGate(
  revision = assessmentRevision(1),
  decisions: readonly OperatorDecisionDefinition[] = [approveAssessment, dispatchFeedback, requestAssessmentChanges],
): ParkedGate {
  return {
    id: "assessment-gate", gate_type: "artifact_approval", gate_step: "assessment_review",
    run_id: address.runId, stage_name: "cohort", unit_id: "cohort", worktree: null, run_state: "active", actionable: true,
    artifact_revision_id: revision.id, assessment_revision_id: revision.id, requires_adjudication: true,
    decision_definitions: decisions, offered_decisions: decisions.map(({ key }) => key),
    resume_actions: decisions.filter(({ operation }) => operation === "plain").map(({ key }) => key),
  };
}

export const recordedDecision = (overrides: Partial<OperatorRevisionDecision> = {}): OperatorRevisionDecision => ({
  id: "decision-1", decision_id: "request_assessment_changes", actor: null, reviewed_revision_id: "assessment:1",
  approved_assessment_revision_id: null, effect_target_revision_id: "assessment:1", review: "assessment_review",
  decision: "request_assessment_changes", effect: "request_changes", target_revision_id: "assessment:1",
  payload: { feedback: "Explain the regression." }, created_at: "2026-07-01T09:00:00Z", ...overrides,
});

export const assessmentApproval = recordedDecision({
  id: "decision-2", decision_id: "accept", decision: "accept", approved_assessment_revision_id: "assessment:2",
  reviewed_revision_id: "build:1", target_revision_id: "build:1", effect_target_revision_id: "build:1",
  effect: "approve", created_at: "2026-07-01T10:00:00Z", payload: {},
});

export const unrelatedDecision = recordedDecision({
  id: "decision-3", review: "build_review", reviewed_revision_id: "build:1",
  target_revision_id: "build:1", effect_target_revision_id: "build:1", created_at: "2026-07-01T11:00:00Z",
});

export const proposalRejection: OperatorRecordedFeedbackDisposition = {
  decision_id: "decision-2", kind: "proposal_rejected", item_id: "rejected", assignment_id: null, round_id: null,
  actor: null, created_at: "2026-07-01T10:00:00Z", reason: "Already covered.",
};
export const followUpRejection: OperatorRecordedFeedbackDisposition = {
  ...proposalRejection, kind: "follow_up_rejected", item_id: "p1", assignment_id: "a1", round_id: "round-1",
  reason: "Follow-up is outside scope.",
};

export const assessmentHistory = (dispositions: readonly OperatorRecordedFeedbackDisposition[] = []): OperatorUnitHistory => ({
  unit_id: address.unitId, next_cursor: null,
  events: [{ id: "event-1", ingress_id: null, writer: { kind: "operator", subject: "operator" },
    event: { kind: "operator_decided", review: "assessment_review", unit: address.unitId, decision: "accept", target: "assessment:2", payload: {} },
    feedback_dispositions: dispositions, created_at: "2026-07-01T10:00:00Z" }],
});

export const reportStatus = (): OperatorAssessmentRead => {
  const status = reassessmentStatus("accepted_by_operator");
  return {
    ...status, approval: { kind: "approved", approval: "decision-2" },
    items: [...status.items, { item: "rejected", assignments: [] }],
    item_sources: [...status.item_sources, { item: "rejected", origin: "proposal", proposal_key: null, instruction: "Add a redundant check" }],
  };
};

export const PARKED_GATE_FIXTURE: ParkedGate = {
  id: "gate-1",
  gate_type: "operator_approval",
  gate_step: null,
  run_id: "run-2",
  stage_name: "approve",
  unit_id: "0",
  artifact_revision_id: "rev-abc",
  worktree: { branch: "cohort/v2_readiness/3-foo", path: "/home/steve/codes/rol/oakridge", base_ref: "epic/v2_readiness" },
  decision_definitions: [{ key: "approve", label: "Approve discrepancy report", operation: "plain", assessment: null, fields: [], payload_schema: "{}",
    submit: { kind: "review", review: "check", decision: "approve", effect: "approve", target_revision_id: "rev-1" } }],
  resume_actions: ["approve"],
  offered_decisions: ["approve", "reject"],
  run_state: "active",
  actionable: true,
};

export const REVISION_FIXTURE: ArtifactRevision = {
  id: "rev-1",
  status: "approved",
  created_at: "2026-07-01T09:00:00Z",
  body: { title: "Spec body" },
  validation: { valid: true },
};

export const ARTIFACT_FIXTURE: ArtifactDetail = {
  id: "art-1",
  type_id: "spec_v2",
  component_id: null,
  capabilities: null,
  anchor_schema: null,
  run_id: "run-1",
  producing_stage: "spec",
  revisions: [REVISION_FIXTURE],
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
export function seedArtifact(client: QueryClient, artifact: ArtifactDetail, gates: ParkedGate[]) {
  client.setQueryData(["oakridge", "artifact", artifact.id], artifact);
  client.setQueryData(["oakridge", "run", artifact.run_id, "gates"], gates);
  client.setQueryData(["oakridge", "artifact", artifact.id, "threads"], []);
  client.setQueryData(["oakridge", "artifact", artifact.id, "review_items"], []);
}

export interface FeedbackLoopFixture {
  artifact?: ArtifactDetail;
  gates?: ParkedGate[];
  status?: OperatorAssessmentRead;
  history?: OperatorUnitHistory;
  statusCode?: number;
  post?: () => Promise<Response>;
}

export const describedArtifact: ArtifactDetail = {
  ...ARTIFACT_FIXTURE,
  revisions: [{
    ...REVISION_FIXTURE,
    body: { details: "Second", summary: "First" },
  }],
  review: {
    viewer: "json",
    layout: "report",
    sections: ["summary", "details"],
  },
};

export const revisedArtifact: ArtifactDetail = {
  ...ARTIFACT_FIXTURE, revisions: [REVISION_FIXTURE, { ...REVISION_FIXTURE, id: "rev-2", status: "draft" }],
};

export const pullRequestArtifact: ArtifactDetail = { ...ARTIFACT_FIXTURE, component_id: "pull_request", link_field: "pr_url", schema: "pr_body", projected_schemas: projectedSchemas as OperatorSchema[],
  revisions: [{ ...REVISION_FIXTURE, body: { summary: "Earlier content", branch: "feature", pr_url: "https://github.com/acme/app/pull/1" } },
    { ...REVISION_FIXTURE, id: "rev-2", body: { summary: "Latest content", branch: "feature", pr_url: "https://github.com/acme/app/pull/1" } }] };

const revisionId = compositeId({ kind: "artifact", runId: "run-1", unitId: "u", name: "brief:raw-revision" });
export const gradingArtifact: ArtifactDetail = { ...ARTIFACT_FIXTURE, component_id: "build_brief", schema: "brief_body", projected_schemas: projectedSchemas as OperatorSchema[], capabilities: { atom_editable: true, commentable: false, reviewable: false, review_items: false },
  revisions: [{ ...REVISION_FIXTURE, id: revisionId, body: currentBrief }] };

export function reassessmentFixture(progress: OperatorAssignmentProgress, decisions: readonly OperatorDecisionDefinition[] = []): FeedbackLoopFixture {
  const revision = assessmentRevision(2);
  return {
    artifact: assessmentArtifact([assessmentRevision(1), revision]),
    gates: decisions.length > 0 ? [assessmentGate(revision, decisions)] : [],
    status: reassessmentStatus(progress),
  };
}

export function dispatchFixture(scenario: "new proposal" | "returned proposal" | "operator item"): FeedbackLoopFixture {
  const revision = assessmentRevision(2);
  const operator = scenario === "operator item";
  const status = scenario === "returned proposal" ? reassessmentStatus("returned_for_update") : assessmentStatus({
    assessment_revision: "assessment:2", ...(operator ? { unresolved_proposals: [], item_sources: [
      { item: "p1", origin: "operator", proposal_key: null, instruction: "Correct this" },
    ] } : {}),
  });
  return { artifact: assessmentArtifact([revision]), gates: [assessmentGate(revision, [operator ? directCorrection : dispatchFeedback])], status };
}

export function assessmentFetch(fixture: FeedbackLoopFixture): (...args: Parameters<typeof fetch>) => Promise<Response> {
  return async (input, init) => {
    const url = String(input);
    if (init?.method === "POST") return fixture.post ? fixture.post() : json({ kind: "committed" });
    if (url.endsWith("/status")) return json(fixture.status ?? assessmentStatus(), fixture.statusCode);
    if (url.includes("/history?")) return json(fixture.history ?? assessmentHistory());
    return new Promise(() => {});
  };
}

export async function gradingFetch(input: RequestInfo | URL): Promise<Response> {
  const path = String(input);
  const status = itemStatus([supportQuestion()]);
  if (path.includes("/items/at")) return json(status.item);
  if (path.includes("/status")) return json(status);
  if (path.includes("/reviewer")) return json({ reviewer_id: "operator" });
  return json({});
}

export function seedReassessment(client: QueryClient, fixture: FeedbackLoopFixture) {
  const revision = assessmentRevision(2);
  fixture.status = { ...(fixture.status ?? assessmentStatus()), assessment_revision: "assessment:2" };
  seedArtifact(client, assessmentArtifact([assessmentRevision(1), revision]), [assessmentGate(revision)]);
  client.setQueryData(["oakridge", "assessment", { run: address.runId, unit: address.unitId, artifact: "assessment" }], fixture.status);
}

export const allAssignmentProgress = assessmentStatus({
  unresolved_proposals: [],
  items: [{ item: "p1", assignments: progressLabels.map(([progress], index) => feedbackAssignment(progress, `a${index}`)) }],
});

export const approvedFixture = (decisions: readonly OperatorRevisionDecision[] = [], component_id = "assessment"): FeedbackLoopFixture => ({
  artifact: { ...assessmentArtifact([assessmentRevision(1), assessmentRevision(2)], decisions), component_id },
  gates: [], status: reportStatus(), history: assessmentHistory([followUpRejection, proposalRejection]),
});
