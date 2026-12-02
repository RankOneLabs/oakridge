import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "../../../components/atoms/Button";
import { TextArea } from "../../../components/atoms/TextArea";
import { randomUuid } from "../../../lib/random-uuid";
import type { ParkedGate } from "../../artifact-types";
import type { AssessmentViewerInput } from "../../artifactRegistry";
import { authorizeAssessmentFeedback, createAssessmentFeedback, type AssessmentAddress } from "../../client-assessment";
import { invalidateCachedRunUnits } from "../../client-units";
import { invalidateAssessmentReads } from "../../hooks/useAssessmentHistory";
import { selectAssessmentAgents, selectAssessmentFeedbackItems, type selectFeedbackRejections } from "../../lib/assessment-feedback";
import { assessmentMutationKey, EMPTY_ITEM_DRAFT, selectItemActions } from "../../lib/assessment-review";
import type { OperatorAssessmentRead } from "../../operator-contracts/projections/assessment-status";
import { assessmentDraftKey, selectAssessmentDraft, useAssessmentDrafts } from "../../state/assessmentDrafts";
import { AssessmentFeedbackItemCard } from "../molecules/AssessmentFeedbackItemCard";

interface AssessmentFeedbackListProps {
  readonly address: AssessmentAddress;
  readonly status: OperatorAssessmentRead;
  readonly body: unknown;
  readonly input: AssessmentViewerInput;
  readonly gate: ParkedGate | null;
  readonly rejections: ReturnType<typeof selectFeedbackRejections>;
}

export function AssessmentFeedbackList({ address, status, body, input, gate, rejections }: AssessmentFeedbackListProps) {
  const items = selectAssessmentFeedbackItems({ status, body, proposal_paths: input.paths, workers: input.workers });
  const agents = selectAssessmentAgents(input.workers);
  const key = assessmentDraftKey(address, status.assessment_revision);
  const draft = useAssessmentDrafts((state) => selectAssessmentDraft(state, key));
  const updateChoice = useAssessmentDrafts((state) => state.updateChoice);
  const setFollowUp = useAssessmentDrafts((state) => state.setFollowUp);
  const setNewInstruction = useAssessmentDrafts((state) => state.setNewInstruction);
  const queryClient = useQueryClient();
  const mutationKey = assessmentMutationKey(address);
  const is_mutating = useIsMutating({ mutationKey }) > 0;
  const mutation = useMutation({
    mutationKey, mutationFn: (send: () => Promise<unknown>) => send(),
    onSuccess: () => {
      invalidateCachedRunUnits(address.run);
      invalidateAssessmentReads(queryClient, address);
    },
  });
  const is_pending_approval = status.approval.kind === "pending";

  return <div className="space-y-4" data-testid="or-assessment-items">
    {items.map((item) => {
      const choice = draft.choices[item.item] ?? EMPTY_ITEM_DRAFT;
      const actions = gate ? selectItemActions({ item, gate, draft: choice }) : null;
      return <AssessmentFeedbackItemCard key={item.item} item={item} actions={actions} draft={choice}
        follow_ups={draft.follow_ups} agents={agents} rejection={rejections.by_item.get(item.item) ?? null}
        follow_up_rejections={rejections.by_assignment} is_disabled={is_mutating || !is_pending_approval}
        onChange={(patch) => updateChoice(key, item.item, patch)}
        onFollowUpChange={(assignment, reason) => setFollowUp(key, assignment, reason)}
        onAuthorize={() => {
          const authorization = actions?.authorize;
          if (!authorization || authorization.is_disabled || is_mutating || !is_pending_approval) return;
          mutation.mutate(() => authorizeAssessmentFeedback(address, {
            request_id: randomUuid(), item: item.item, target_revision: authorization.target_revision_id,
            instruction: choice.instruction.trim(), recipients: [...choice.recipients],
          }));
        }} />;
    })}
    {gate && is_pending_approval && <div className="space-y-2">
      <TextArea aria-label="Operator feedback" value={draft.new_instruction} disabled={is_mutating}
        onChange={(event) => setNewInstruction(key, event.target.value)} />
      <Button disabled={!draft.new_instruction.trim() || is_mutating} onClick={() => mutation.mutate(async () => {
        await createAssessmentFeedback(address, { request_id: randomUuid(), instruction: draft.new_instruction.trim(), citation: null });
        if (useAssessmentDrafts.getState().drafts.has(key)) setNewInstruction(key, "");
      })}>Add feedback</Button>
    </div>}
    {mutation.error && <p role="alert">{mutation.error.message}</p>}
  </div>;
}
