import type { ChipTone } from "../../components/atoms/Chip";
import type { OperatorAssignmentProgress, OperatorPathSegment } from "../operator-contracts/core-client/core-types";
import type { OperatorAssessmentRead } from "../operator-contracts/projections/assessment-status";
import type { OperatorProjectedWorker, OperatorRevisionDecision } from "../operator-contracts/projections/unit-view";
import type { OperatorRecordedFeedbackDisposition } from "../operator-contracts/storage/read-store";

export type AssessmentFeedbackDisposition = "undecided" | "dispatched" | "rejected";

export interface AssessmentProposalEvidence {
  readonly revision_id: string;
  readonly pointer: string;
}

interface AssessmentProposal {
  readonly instruction: string;
  readonly evidence: AssessmentProposalEvidence | null;
}

export interface AssessmentAssignmentView {
  readonly assignment: string;
  readonly recipient_key: string;
  readonly recipient_label: string;
  readonly progress: OperatorAssignmentProgress;
  readonly progress_label: string;
}

export interface AssessmentFeedbackItem {
  readonly item: string;
  readonly origin: "proposal" | "operator";
  readonly proposal_key: string | null;
  readonly instruction: string;
  readonly evidence: AssessmentProposalEvidence | null;
  readonly disposition: AssessmentFeedbackDisposition;
  readonly is_unresolved: boolean;
  readonly is_returned_for_update: boolean;
  readonly assignments: readonly AssessmentAssignmentView[];
}

export interface AssessmentFeedbackItemsInput {
  readonly status: OperatorAssessmentRead;
  readonly body: unknown;
  readonly proposal_paths: readonly (readonly OperatorPathSegment[])[];
  readonly workers: readonly OperatorProjectedWorker[];
}

export function selectAssessmentAgents(workers: readonly OperatorProjectedWorker[]): readonly OperatorProjectedWorker[] {
  return workers.filter(({ kind }) => kind === "agent");
}

function valuesAtPath(body: unknown, path: readonly OperatorPathSegment[]): unknown[] {
  const [segment, ...rest] = path;
  if (!segment) return [body];
  if (segment.kind === "each") return Array.isArray(body) ? body.flatMap((item) => valuesAtPath(item, rest)) : [];
  if (!body || typeof body !== "object" || !Object.hasOwn(body, segment.value)) return [];
  return valuesAtPath((body as Readonly<Record<string, unknown>>)[segment.value], rest);
}

function selectProposalEvidence(citation: unknown): AssessmentProposalEvidence | null {
  if (typeof citation !== "object" || citation === null || !("revision_id" in citation)
    || !("pointer" in citation) || typeof citation.revision_id !== "string" || typeof citation.pointer !== "string") return null;
  return { revision_id: citation.revision_id, pointer: citation.pointer };
}

export function selectProposalsByKey(
  body: unknown, proposal_paths: AssessmentFeedbackItemsInput["proposal_paths"],
): ReadonlyMap<string, AssessmentProposal> {
  return new Map(proposal_paths.flatMap((path) => valuesAtPath(body, path)).flatMap((value) => {
    if (typeof value !== "object" || value === null || !("key" in value) || !("instruction" in value)
      || typeof value.key !== "string" || typeof value.instruction !== "string") return [];
    return [[value.key, {
      instruction: value.instruction, evidence: selectProposalEvidence("citation" in value ? value.citation : null),
    }] as const];
  }));
}

export function selectAssessmentFeedbackItems({
  status, body, proposal_paths, workers,
}: AssessmentFeedbackItemsInput): readonly AssessmentFeedbackItem[] {
  const proposals = selectProposalsByKey(body, proposal_paths);
  const sources = new Map(status.item_sources.map((source) => [source.item, source]));
  const labels = new Map(workers.map((worker) => [worker.key, worker.label]));
  const unresolved = new Set(status.unresolved_proposals);
  return status.items.map(({ item, assignments }) => {
    const source = sources.get(item);
    const origin = source?.origin ?? "proposal";
    const proposal_key = source?.proposal_key ?? null;
    const proposal = proposal_key === null ? undefined : proposals.get(proposal_key);
    const is_unresolved = unresolved.has(item);
    return {
      item, origin, proposal_key, is_unresolved,
      instruction: proposal?.instruction ?? source?.instruction ?? item,
      evidence: proposal?.evidence ?? null,
      disposition: is_unresolved ? "undecided" : assignments.length > 0 ? "dispatched" : origin === "operator" ? "undecided" : "rejected",
      is_returned_for_update: assignments.some(({ progress }) => progress === "returned_for_update"),
      assignments: assignments.map(({ assignment, recipient, progress }) => ({
        assignment, recipient_key: recipient, recipient_label: labels.get(recipient) ?? recipient,
        progress, progress_label: selectAssignmentProgressLabel(progress),
      })),
    };
  });
}

export function selectAssignmentProgressLabel(progress: OperatorAssignmentProgress): string {
  switch (progress) {
    case "awaiting_update": return "Awaiting builder update";
    case "awaiting_verification": return "Awaiting assessor verification";
    case "returned_for_update": return "Returned for update";
    case "assessor_verified": return "Verified by assessor";
    case "accepted_by_operator": return "Accepted by operator";
  }
}

export function selectAssignmentProgressTone(progress: OperatorAssignmentProgress): ChipTone {
  switch (progress) {
    case "awaiting_update":
    case "awaiting_verification": return "info";
    case "returned_for_update": return "warning";
    case "assessor_verified":
    case "accepted_by_operator": return "success";
  }
}

export function selectDispositionLabel(disposition: AssessmentFeedbackDisposition): string {
  switch (disposition) {
    case "undecided": return "Needs decision";
    case "dispatched": return "Dispatched";
    case "rejected": return "Rejected";
  }
}

export function selectDispositionTone(disposition: AssessmentFeedbackDisposition): ChipTone {
  switch (disposition) {
    case "undecided": return "warning";
    case "dispatched": return "info";
    case "rejected": return "muted";
  }
}

export interface AssessmentRejection {
  readonly reason: string | null;
  readonly created_at: string;
}

interface AssessmentFeedbackRejections {
  readonly by_item: ReadonlyMap<string, AssessmentRejection>;
  readonly by_assignment: ReadonlyMap<string, readonly AssessmentRejection[]>;
}

export function selectFeedbackRejections(dispositions: readonly OperatorRecordedFeedbackDisposition[]): AssessmentFeedbackRejections {
  const by_item = new Map<string, AssessmentRejection>();
  const by_assignment = new Map<string, AssessmentRejection[]>();
  for (const { kind, item_id, assignment_id, reason, created_at } of dispositions) {
    if (kind === "proposal_rejected" && item_id !== null) {
      const prior = by_item.get(item_id);
      if (!prior || prior.created_at < created_at) by_item.set(item_id, { reason, created_at });
    }
    if (kind === "follow_up_rejected" && assignment_id !== null) {
      const prior = by_assignment.get(assignment_id);
      if (prior) prior.push({ reason, created_at });
      else by_assignment.set(assignment_id, [{ reason, created_at }]);
    }
  }
  for (const rejections of by_assignment.values()) {
    rejections.sort((left, right) => left.created_at.localeCompare(right.created_at));
  }
  return { by_item, by_assignment };
}

interface AssessmentDecisionHistoryInput {
  readonly recorded_decisions: readonly OperatorRevisionDecision[];
  readonly revision_ids: ReadonlySet<string>;
}

export function selectAssessmentDecisionHistory({
  recorded_decisions, revision_ids,
}: AssessmentDecisionHistoryInput): readonly OperatorRevisionDecision[] {
  return recorded_decisions.filter(({ target_revision_id, reviewed_revision_id, approved_assessment_revision_id }) =>
    revision_ids.has(target_revision_id)
    || (reviewed_revision_id !== null && revision_ids.has(reviewed_revision_id))
    || (approved_assessment_revision_id !== null && revision_ids.has(approved_assessment_revision_id)));
}
