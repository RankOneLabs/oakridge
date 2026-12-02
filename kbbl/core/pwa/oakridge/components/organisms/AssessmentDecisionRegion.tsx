import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "../../../components/atoms/Button";
import { randomUuid } from "../../../lib/random-uuid";
import type { ParkedGate } from "../../artifact-types";
import type { AssessmentViewerInput } from "../../artifactRegistry";
import { decideAssessment } from "../../client-assessment";
import { invalidateCachedRunUnits } from "../../client-units";
import { invalidateAssessmentReads } from "../../hooks/useAssessmentHistory";
import { useAssessmentStatus } from "../../hooks/useAssessmentStatus";
import { assessmentMutationKey, EMPTY_DRAFT, selectAssessmentDecisionContext, selectAssessmentFinalDecisions,
  selectDecisionDispositions, selectDraftDispositions } from "../../lib/assessment-review";
import { assessmentDraftKey, selectAssessmentDraft, useAssessmentDrafts } from "../../state/assessmentDrafts";
import { GateDecisionActions } from "./GateDecisionActions";

interface AssessmentPlainDecisions {
  readonly copy: { readonly title: string; readonly description: string };
  readonly artifact_revision_id: string;
}

interface AssessmentDecisionRegionProps {
  readonly gate: ParkedGate;
  readonly input: AssessmentViewerInput | null;
  readonly run_id: string;
  readonly revision_id: string;
  readonly plain: AssessmentPlainDecisions | null;
}

export function AssessmentDecisionRegion({ gate, input, run_id, revision_id, plain }: AssessmentDecisionRegionProps) {
  const { address, presentation } = useAssessmentStatus({ input, run_id, revision_id, gate });
  const decision = selectAssessmentDecisionContext({ presentation, address, review: gate.gate_step, subject: input?.subject ?? null });
  const key = decision ? assessmentDraftKey(decision.address, decision.status.assessment_revision) : null;
  const draft = useAssessmentDrafts((state) => key ? selectAssessmentDraft(state, key) : EMPTY_DRAFT);
  const queryClient = useQueryClient();
  const mutationKey = address ? assessmentMutationKey(address) : undefined;
  const is_mutating = useIsMutating({ mutationKey }) > 0;
  const mutation = useMutation({
    mutationKey, mutationFn: (send: () => Promise<unknown>) => send(),
    onSuccess: () => {
      if (!address) return;
      invalidateCachedRunUnits(address.run);
      invalidateAssessmentReads(queryClient, address);
    },
  });
  const decisions = decision
    ? selectAssessmentFinalDecisions({ gate, includes_plain: false }).flatMap(({ definition }) => {
      const { address, review, subject, status } = decision;
      const submit = definition.submit;
      if (submit.kind !== "review") return [];
      const is_withheld = definition.is_available === false;
      return [<div key={definition.key}>
        <Button variant={submit.effect === "approve" ? "primary" : "secondary"} disabled={is_mutating || is_withheld}
          onClick={() => mutation.mutate(() => decideAssessment(address, review, {
            request_id: randomUuid(), decision: submit.decision, target: status.assessment_revision, assessed_revision: subject,
            dispositions: [...selectDecisionDispositions({
              dispositions: selectDraftDispositions({ status, draft }), operation: definition.operation, item_sources: status.item_sources,
            })],
          }))}>{definition.label}</Button>
        {is_withheld && definition.disabled_reason && <span role="status"> — {definition.disabled_reason}</span>}
      </div>];
    }) : [];
  if (decisions.length === 0 && !plain) return null;
  return <section className="space-y-3" aria-label="Assessment decisions" data-testid="or-assessment-decisions">
    {decisions.length > 0 && <div className="flex flex-wrap gap-2">{decisions}</div>}
    {plain && <section data-assessment-corrections className="or-artifact-decision-bar" data-testid="or-artifact-gate-actions">
      <div><strong>{plain.copy.title}</strong><p>{plain.copy.description}</p></div>
      <fieldset className="contents" disabled={is_mutating}>
        <GateDecisionActions gate={gate} artifactRevisionId={plain.artifact_revision_id} />
      </fieldset>
    </section>}
    {mutation.error && <p role="alert">{mutation.error.message}</p>}
  </section>;
}
