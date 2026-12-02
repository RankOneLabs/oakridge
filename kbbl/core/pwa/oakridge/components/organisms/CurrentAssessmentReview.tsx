import type { PropsWithChildren } from "react";
import { FeedbackMessage } from "../../../components/atoms/FeedbackMessage";
import type { ViewerProps } from "../../artifactRegistry";
import { useAssessmentHistory } from "../../hooks/useAssessmentHistory";
import { useAssessmentStatus } from "../../hooks/useAssessmentStatus";
import { selectAssessmentFeedbackItems, selectFeedbackRejections } from "../../lib/assessment-feedback";
import { selectAssessmentFinalDecisions, selectAssessmentSummary } from "../../lib/assessment-review";
import { AssessmentReport } from "../molecules/AssessmentReport";
import { AssessmentSummary } from "../molecules/AssessmentSummary";
import { StructuredValue } from "../molecules/StructuredValue";
import { AssessmentFeedbackList } from "./AssessmentFeedbackList";

export function CurrentAssessmentReview({ body, source, assessment, gate, children }: PropsWithChildren<ViewerProps>) {
  const { address, enabled, presentation } = useAssessmentStatus({
    input: assessment, run_id: source?.run_id, revision_id: source?.revision_id, gate,
  });
  const history = useAssessmentHistory(address, enabled);

  return <section className="space-y-4" data-testid="or-assessment-viewer">
    {presentation.kind === "body" && <>
      {!children && <><h3>Assessment</h3><StructuredValue value={body} /></>}
      {presentation.error !== null && <p role="alert">{presentation.error}</p>}
    </>}
    {presentation.kind === "superseded" && <>
      <p role="status">A newer assessment is available. Open the latest revision to review it.</p>
      {!children && <StructuredValue value={body} />}
    </>}
    {presentation.kind !== "body" && presentation.kind !== "superseded" && address && assessment && (() => {
      const { status } = presentation;
      const items = selectAssessmentFeedbackItems({ status, body, proposal_paths: assessment.paths, workers: assessment.workers });
      const rejections = selectFeedbackRejections(history.data ?? []);
      const activeGate = presentation.kind === "active" ? gate ?? null : null;
      const decisions = activeGate ? selectAssessmentFinalDecisions({
        gate: activeGate, includes_plain: activeGate.artifact_revision_id === source?.revision_id,
      }) : [];
      return <>
        {presentation.kind === "report" ? <AssessmentReport items={items} decisions={assessment.decisions} rejections={rejections} /> : <>
          <AssessmentSummary summary={selectAssessmentSummary({ items, decisions })} />
          <AssessmentFeedbackList address={address} status={status} body={body} input={assessment} gate={activeGate} rejections={rejections} />
        </>}
        {history.error && <FeedbackMessage tone="danger">Feedback history unavailable: {history.error.message}</FeedbackMessage>}
      </>;
    })()}
    {children}
  </section>;
}
