import { Button } from "../../../components/atoms/Button";
import { Checkbox } from "../../../components/atoms/Checkbox";
import { Chip } from "../../../components/atoms/Chip";
import { Select } from "../../../components/atoms/Select";
import { TextArea } from "../../../components/atoms/TextArea";
import { selectAssignmentProgressTone, selectDispositionLabel, selectDispositionTone,
  type AssessmentFeedbackItem, type AssessmentRejection } from "../../lib/assessment-feedback";
import type { AssessmentItemActions, AssessmentItemDraft } from "../../lib/assessment-review";
import type { OperatorProjectedWorker } from "../../operator-contracts/projections/unit-view";

interface AssessmentFeedbackItemCardProps {
  readonly item: AssessmentFeedbackItem;
  readonly actions: AssessmentItemActions | null;
  readonly draft: AssessmentItemDraft;
  readonly follow_ups: Readonly<Record<string, string>>;
  readonly agents: readonly OperatorProjectedWorker[];
  readonly rejection: AssessmentRejection | null;
  readonly follow_up_rejections: ReadonlyMap<string, readonly AssessmentRejection[]>;
  readonly is_disabled: boolean;
  readonly onChange: (patch: Partial<AssessmentItemDraft>) => void;
  readonly onFollowUpChange: (assignment: string, reason: string) => void;
  readonly onAuthorize: () => void;
}

export function AssessmentFeedbackItemCard({
  item, actions, draft, follow_ups, agents, rejection, follow_up_rejections,
  is_disabled, onChange, onFollowUpChange, onAuthorize,
}: AssessmentFeedbackItemCardProps) {
  return <article className="space-y-3 rounded-lg border border-[var(--border-muted)] p-4"
    data-testid="or-assessment-item" data-item={item.item} data-disposition={item.disposition}>
    <h4 className="whitespace-pre-wrap font-semibold">{item.instruction}</h4>
    <div className="flex flex-wrap gap-2">
      <Chip tone={selectDispositionTone(item.disposition)}>{selectDispositionLabel(item.disposition)}</Chip>
      {item.is_returned_for_update && <Chip tone="warning" testId="or-assessment-returned">Returned for update</Chip>}
    </div>
    {item.evidence && <p className="break-all text-sm text-[var(--text-secondary)]" data-testid="or-assessment-evidence">
      Cites {item.evidence.pointer} in {item.evidence.revision_id}
    </p>}
    {item.assignments.length === 0 ? <p>No recipients yet</p> : <ul className="space-y-2">
      {item.assignments.map(({ assignment, recipient_label, progress, progress_label }) => <li key={assignment}
        data-testid="or-assignment-progress" data-progress={progress}>
        <div className="flex flex-wrap items-center gap-2">
          <span>{recipient_label}</span>
          <Chip tone={selectAssignmentProgressTone(progress)}>{progress_label}</Chip>
        </div>
        {follow_up_rejections.get(assignment)?.map(({ reason, created_at }, index) =>
          <p className="whitespace-pre-wrap" key={`${created_at}:${index}`}>
            Follow-up rejected{reason === null ? "." : `: ${reason}`}
          </p>)}
        {actions?.follow_up_assignments.includes(assignment) && <label className="mt-2 block space-y-1">
          <span>Follow-up rejection reason for {recipient_label}</span>
          <TextArea disabled={is_disabled} value={follow_ups[assignment] ?? ""}
            onChange={(event) => onFollowUpChange(assignment, event.target.value)} />
        </label>}
      </li>)}
    </ul>}
    {rejection && <p className="whitespace-pre-wrap">Rejected{rejection.reason === null ? "." : `: ${rejection.reason}`}</p>}
    {actions && <fieldset className="space-y-3" disabled={is_disabled}>
      {actions.can_choose_disposition && <Select aria-label="Disposition" value={draft.kind}
        onChange={(event) => onChange({ kind: event.target.value === "dispatch" ? "dispatch" : "reject" })}>
        <option value="reject">Reject</option><option value="dispatch">Dispatch</option>
      </Select>}
      {actions.text_label && <TextArea aria-label={actions.text_label} value={draft.instruction}
        onChange={(event) => onChange({ instruction: event.target.value })} />}
      {actions.shows_recipients && <div className="flex flex-wrap gap-3">
        {agents.map(({ key, label }) => <label className="flex items-center gap-2" key={key}>
          <Checkbox type="checkbox" checked={draft.recipients.includes(key)} onChange={(event) => onChange({
            recipients: event.target.checked ? [...draft.recipients, key] : draft.recipients.filter((recipient) => recipient !== key),
          })} /> {label}
        </label>)}
      </div>}
      {actions.authorize && <div>
        <Button disabled={actions.authorize.is_disabled} onClick={onAuthorize}>Authorize dispatch</Button>
        {actions.authorize.withheld_reason && <span role="status"> — {actions.authorize.withheld_reason}</span>}
      </div>}
    </fieldset>}
  </article>;
}
