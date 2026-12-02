import type { AssessmentSummary as Summary } from "../../lib/assessment-review";

interface AssessmentSummaryProps {
  readonly summary: Summary;
}

export function AssessmentSummary({ summary }: AssessmentSummaryProps) {
  const { undecided_count, returned_count, awaiting_update_count, awaiting_verification_count, next_decisions, blocked_decisions } = summary;
  return <div className="space-y-1" data-testid="or-assessment-summary">
    <p>{undecided_count === 0 ? "No items need a decision"
      : undecided_count === 1 ? "1 item needs a decision" : `${undecided_count} items need a decision`}</p>
    {returned_count > 0 && <p>{returned_count} returned for update</p>}
    {awaiting_update_count > 0 && <p>{awaiting_update_count} awaiting builder update</p>}
    {awaiting_verification_count > 0 && <p>{awaiting_verification_count} awaiting assessor verification</p>}
    {next_decisions.length > 0 && <p>Next step: {next_decisions.join(" or ")}</p>}
    {blocked_decisions.map(({ label, reason }, index) =>
      <p key={`${label}:${index}`}>{reason === null ? `${label} is unavailable.` : `${label} is unavailable: ${reason}`}</p>)}
  </div>;
}
