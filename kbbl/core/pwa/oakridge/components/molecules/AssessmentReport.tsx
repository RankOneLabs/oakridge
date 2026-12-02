import { Chip } from "../../../components/atoms/Chip";
import { formatExactTime } from "../../../lib/time";
import { objectValue, textValue } from "../../adapters/core";
import type { AssessmentFeedbackItem, selectFeedbackRejections } from "../../lib/assessment-feedback";
import { EMPTY_DRAFT, EMPTY_ITEM_DRAFT, selectAssessmentSummary } from "../../lib/assessment-review";
import type { OperatorRevisionDecision } from "../../operator-contracts/projections/unit-view";
import { AssessmentFeedbackItemCard } from "./AssessmentFeedbackItemCard";

interface AssessmentReportProps {
  readonly items: readonly AssessmentFeedbackItem[];
  readonly decisions: readonly OperatorRevisionDecision[];
  readonly rejections: ReturnType<typeof selectFeedbackRejections>;
}

const ignoreEdit = () => {};

export function AssessmentReport({ items, decisions, rejections }: AssessmentReportProps) {
  const progress = selectAssessmentSummary({ items, decisions: [] });
  return <section className="space-y-4" data-testid="or-assessment-report">
    <div className="flex flex-wrap items-center gap-2">
      <h3 className="font-semibold">Assessment report</h3>
      <Chip tone="success">Approved</Chip>
    </div>
    <p>{progress.undecided_count} needing a decision · {progress.returned_count} returned for update
      {" · "}{progress.awaiting_update_count} awaiting builder update
      {" · "}{progress.awaiting_verification_count} awaiting assessor verification</p>
    {items.map((item) => <AssessmentFeedbackItemCard key={item.item} item={item} actions={null} draft={EMPTY_ITEM_DRAFT}
      follow_ups={EMPTY_DRAFT.follow_ups} agents={[]} rejection={rejections.by_item.get(item.item) ?? null}
      follow_up_rejections={rejections.by_assignment} is_disabled={true}
      onChange={ignoreEdit} onFollowUpChange={ignoreEdit} onAuthorize={ignoreEdit} />)}
    <ol className="space-y-2" data-testid="or-assessment-decision-history">
      {decisions.map(({ id, decision, review, effect, created_at, payload }) => {
        const feedback = textValue(objectValue(payload)?.feedback);
        return <li key={id}>
          <p>{decision} ({review}) · {effect} · <time dateTime={created_at}>{formatExactTime(created_at)}</time></p>
          {feedback && <p className="whitespace-pre-wrap">{feedback}</p>}
        </li>;
      })}
    </ol>
    {decisions.length === 0 && <p>No recorded decisions.</p>}
  </section>;
}
