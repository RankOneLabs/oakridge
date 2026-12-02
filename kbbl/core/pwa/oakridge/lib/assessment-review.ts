import { artifactKeyFromComposite, compositeId, parseCompositeId, selectGateDecision } from "../adapters/core";
import type { ArtifactDetail, ArtifactRevision, ParkedGate } from "../artifact-types";
import type { AssessmentViewerInput } from "../artifactRegistry";
import type { AssessmentAddress } from "../client-assessment";
import type { OperatorFeedbackDisposition } from "../operator-contracts/core-client/core-types";
import type { OperatorAssessmentRead } from "../operator-contracts/projections/assessment-status";
import type { OperatorDecisionDefinition } from "../operator-contracts/projections/unit-view";
import type { AssessmentFeedbackItem } from "./assessment-feedback";

export interface AssessmentItemDraft {
  readonly kind: "reject" | "dispatch";
  readonly instruction: string;
  readonly recipients: readonly string[];
}

export const EMPTY_ITEM_DRAFT: AssessmentItemDraft = { kind: "reject", instruction: "", recipients: [] };

export interface AssessmentDraft {
  readonly choices: Readonly<Record<string, AssessmentItemDraft>>;
  readonly follow_ups: Readonly<Record<string, string>>;
  readonly new_instruction: string;
}

export const EMPTY_DRAFT: AssessmentDraft = { choices: {}, follow_ups: {}, new_instruction: "" };

interface DraftDispositionsInput {
  readonly status: OperatorAssessmentRead;
  readonly draft: AssessmentDraft;
}

export function selectDraftDispositions({ status, draft }: DraftDispositionsInput): readonly OperatorFeedbackDisposition[] {
  return [
    ...status.items.flatMap(({ item }): OperatorFeedbackDisposition[] => {
      const choice = draft.choices[item];
      const instruction = choice?.instruction.trim();
      if (!instruction) return [];
      if (choice.kind === "reject" && status.unresolved_proposals.includes(item)) return [{ kind: "reject", item, reason: instruction }];
      return choice.recipients.length > 0 ? [{ kind: "dispatch", item, instruction, recipients: [...choice.recipients] }] : [];
    }),
    ...Object.entries(draft.follow_ups).flatMap(([assignment, reason]): OperatorFeedbackDisposition[] =>
      reason.trim() ? [{ kind: "reject_follow_up", assignment, reason: reason.trim() }] : []),
  ];
}

interface DecisionDispositionsInput {
  readonly dispositions: readonly OperatorFeedbackDisposition[];
  readonly operation: OperatorDecisionDefinition["operation"];
  readonly item_sources: OperatorAssessmentRead["item_sources"];
}

export function selectDecisionDispositions({ dispositions, operation, item_sources }: DecisionDispositionsInput): readonly OperatorFeedbackDisposition[] {
  return dispositions.filter((entry) => {
    switch (entry.kind) {
      case "reject": return true;
      case "reject_follow_up": return operation === "approve_assessment";
      case "dispatch": return operation === (item_sources.find(({ item }) => item === entry.item)?.origin === "operator"
        ? "direct_correction" : "dispatch_feedback");
    }
  });
}

export const ADJUDICATION_OPERATIONS: readonly OperatorDecisionDefinition["operation"][] = [
  "approve_assessment", "dispatch_feedback", "direct_correction",
];

export type AssessmentFinalDecision =
  | { readonly kind: "adjudication"; readonly definition: OperatorDecisionDefinition }
  | { readonly kind: "plain"; readonly definition: OperatorDecisionDefinition };

interface FinalDecisionsInput {
  readonly gate: ParkedGate;
  readonly includes_plain: boolean;
}

export function selectAssessmentFinalDecisions({ gate, includes_plain }: FinalDecisionsInput): readonly AssessmentFinalDecision[] {
  const adjudication = (gate.decision_definitions ?? []).flatMap((definition): AssessmentFinalDecision[] =>
    definition.submit.kind === "review" && ADJUDICATION_OPERATIONS.includes(definition.operation)
      ? [{ kind: "adjudication", definition }] : []);
  if (!includes_plain) return adjudication;
  return [...adjudication, ...gate.resume_actions.flatMap((action): AssessmentFinalDecision[] => {
    const definition = selectGateDecision(gate, action);
    return definition ? [{ kind: "plain", definition }] : [];
  })];
}

interface AssessmentAuthorizationAction {
  readonly target_revision_id: string;
  readonly is_disabled: boolean;
  readonly withheld_reason: string | null;
}

export interface AssessmentItemActions {
  readonly can_choose_disposition: boolean;
  readonly text_label: "Rejection reason" | "Instruction" | null;
  readonly shows_recipients: boolean;
  readonly authorize: AssessmentAuthorizationAction | null;
  readonly follow_up_assignments: readonly string[];
}

interface ItemActionsInput {
  readonly item: AssessmentFeedbackItem;
  readonly gate: ParkedGate;
  readonly draft: AssessmentItemDraft;
}

export function selectItemActions({ item, gate, draft }: ItemActionsInput): AssessmentItemActions {
  const operation = item.origin === "operator" ? "direct_correction" : "dispatch_feedback";
  const dispatch = gate.decision_definitions?.find((entry) => entry.operation === operation);
  const submit = dispatch?.submit;
  const is_withheld = dispatch?.is_available === false;
  const is_authorizable = submit?.kind === "review"
    && (item.is_unresolved || (item.origin === "operator" && item.assignments.length === 0) || item.is_returned_for_update);
  const is_dispatching = !item.is_unresolved || draft.kind === "dispatch";
  return {
    can_choose_disposition: item.is_unresolved,
    text_label: item.is_unresolved || is_authorizable
      ? (item.is_unresolved && draft.kind === "reject" ? "Rejection reason" : "Instruction") : null,
    shows_recipients: is_authorizable && !is_withheld && is_dispatching,
    authorize: is_authorizable && is_dispatching ? {
      target_revision_id: submit.target_revision_id,
      is_disabled: is_withheld || !draft.instruction.trim() || draft.recipients.length === 0,
      withheld_reason: is_withheld ? dispatch?.disabled_reason ?? null : null,
    } : null,
    follow_up_assignments: item.assignments.filter(({ progress }) => progress === "returned_for_update").map(({ assignment }) => assignment),
  };
}

interface BlockedAssessmentDecision {
  readonly label: string;
  readonly reason: string | null;
}

export interface AssessmentSummary {
  readonly undecided_count: number;
  readonly returned_count: number;
  readonly awaiting_update_count: number;
  readonly awaiting_verification_count: number;
  readonly next_decisions: readonly string[];
  readonly blocked_decisions: readonly BlockedAssessmentDecision[];
}

interface SummaryInput {
  readonly items: readonly AssessmentFeedbackItem[];
  readonly decisions: readonly AssessmentFinalDecision[];
}

export function selectAssessmentSummary({ items, decisions }: SummaryInput): AssessmentSummary {
  return {
    undecided_count: items.filter(({ disposition }) => disposition === "undecided").length,
    returned_count: items.filter(({ is_returned_for_update }) => is_returned_for_update).length,
    awaiting_update_count: items.filter(({ assignments }) => assignments.some(({ progress }) => progress === "awaiting_update")).length,
    awaiting_verification_count: items.filter(({ assignments }) => assignments.some(({ progress }) => progress === "awaiting_verification")).length,
    next_decisions: decisions.flatMap(({ definition }) => definition.is_available !== false ? [definition.label] : []),
    blocked_decisions: decisions.flatMap(({ definition }) => definition.is_available === false
      ? [{ label: definition.label, reason: definition.disabled_reason ?? null }] : []),
  };
}

export type AssessmentStatusRead =
  | { readonly kind: "disabled" }
  | { readonly kind: "loading" }
  | { readonly kind: "error"; readonly message: string }
  | { readonly kind: "loaded"; readonly status: OperatorAssessmentRead };

export type AssessmentPresentation =
  | { readonly kind: "body"; readonly error: string | null }
  | { readonly kind: "superseded" }
  | { readonly kind: "active"; readonly status: OperatorAssessmentRead }
  | { readonly kind: "in_progress"; readonly status: OperatorAssessmentRead }
  | { readonly kind: "report"; readonly status: OperatorAssessmentRead };

export interface AssessmentReadInput {
  readonly input: AssessmentViewerInput | null | undefined;
  readonly run_id: string | undefined;
  readonly revision_id: string | undefined;
  readonly gate: ParkedGate | null | undefined;
}

export function selectAssessmentReadContext({ input, run_id, revision_id, gate }: AssessmentReadInput) {
  const address = input && run_id !== undefined ? selectAssessmentAddress(input, run_id) : null;
  const has_open_adjudication = revision_id !== undefined && gate?.requires_adjudication === true
    && gate.assessment_revision_id === revision_id;
  return { address, has_open_adjudication, enabled: address !== null && (input?.has_assessment_operations === true || has_open_adjudication) };
}

interface AssessmentQueryState {
  readonly data: OperatorAssessmentRead | undefined;
  readonly error: Error | null;
}

export function selectAssessmentStatusRead(enabled: boolean, query: AssessmentQueryState): AssessmentStatusRead {
  if (!enabled) return { kind: "disabled" };
  if (query.error) return { kind: "error", message: query.error.message };
  return query.data ? { kind: "loaded", status: query.data } : { kind: "loading" };
}

interface PresentationInput {
  readonly read: AssessmentStatusRead;
  readonly address: AssessmentAddress | null;
  readonly revision_id: string | undefined;
  readonly has_open_adjudication: boolean;
}

export function selectAssessmentPresentation({ read, address, revision_id, has_open_adjudication }: PresentationInput): AssessmentPresentation {
  if (read.kind !== "loaded") return { kind: "body", error: read.kind === "error" ? read.message : null };
  if (!address || revision_id === undefined || !selectIsCurrentAssessmentRevision({ address, status: read.status, revision_id })) {
    return { kind: "superseded" };
  }
  if (has_open_adjudication) return { kind: "active", status: read.status };
  if (read.status.approval.kind === "approved") return { kind: "report", status: read.status };
  return { kind: "in_progress", status: read.status };
}

interface CurrentAssessmentRevisionInput {
  readonly address: AssessmentAddress;
  readonly status: OperatorAssessmentRead;
  readonly revision_id: string;
}

export function selectIsCurrentAssessmentRevision({ address, status, revision_id }: CurrentAssessmentRevisionInput): boolean {
  return compositeId({ kind: "artifact", runId: address.run, unitId: address.unit, name: `${address.artifact}:${status.assessment_revision}` }) === revision_id;
}

interface AssessmentDecisionInput {
  readonly presentation: AssessmentPresentation;
  readonly address: AssessmentAddress | null;
  readonly review: string | null;
  readonly subject: string | null;
}

export function selectAssessmentDecisionContext({ presentation, address, review, subject }: AssessmentDecisionInput) {
  if (presentation.kind !== "active" || presentation.status.approval.kind !== "pending"
    || address === null || review === null || subject === null) return null;
  return { address, review, subject, status: presentation.status };
}

interface ViewerInput {
  readonly artifact: ArtifactDetail;
  readonly revision: ArtifactRevision;
}

export function selectAssessmentViewerInput({ artifact, revision }: ViewerInput): AssessmentViewerInput | null {
  const parsed = parseCompositeId(artifact.id, "artifact");
  if (!parsed.ok) return null;
  const { unitId, name } = parsed.value;
  return {
    unitId, artifact: artifactKeyFromComposite(name), subject: revision.subject_revision_id ?? null,
    paths: artifact.proposal_paths ?? [], workers: artifact.projected_workers ?? [],
    has_assessment_operations: artifact.has_assessment_operations ?? false, decisions: artifact.assessment_decisions ?? [],
  };
}

export const selectAssessmentAddress = (input: AssessmentViewerInput, run_id: string): AssessmentAddress =>
  ({ run: run_id, unit: input.unitId, artifact: input.artifact });

export const assessmentMutationKey = (address: AssessmentAddress) =>
  ["oakridge", "assessment-mutation", address.run, address.unit, address.artifact] as const;
