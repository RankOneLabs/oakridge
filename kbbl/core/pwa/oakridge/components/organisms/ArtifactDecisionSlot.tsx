import type { ArtifactDetail, ArtifactRevision, ParkedGate } from "../../artifact-types";
import type { AssessmentViewerInput } from "../../artifactRegistry";
import { selectArtifactDecisionCopy } from "../../lib/artifact-page-gates";
import { AssessmentDecisionRegion } from "./AssessmentDecisionRegion";
import { GateDecisionActions } from "./GateDecisionActions";

interface ArtifactDecisionSlotProps {
  readonly artifactGate: ParkedGate | null;
  readonly adjudicationGate: ParkedGate | null;
  readonly isLatestRevision: boolean;
  readonly revision: ArtifactRevision;
  readonly artifact: ArtifactDetail;
  readonly assessmentInput: AssessmentViewerInput | null;
}

export function ArtifactDecisionSlot({ artifactGate, adjudicationGate, isLatestRevision, revision, artifact, assessmentInput }: ArtifactDecisionSlotProps) {
  if (!isLatestRevision) return null;
  const decisionCopy = artifactGate && selectArtifactDecisionCopy(artifactGate, adjudicationGate);
  const plain = decisionCopy && artifactGate && !(artifactGate.requires_adjudication && artifactGate.resume_actions.length === 0)
    ? { copy: decisionCopy, artifact_revision_id: revision.id } : null;
  return <>
    {adjudicationGate && <AssessmentDecisionRegion gate={adjudicationGate} input={assessmentInput}
      run_id={artifact.run_id} revision_id={revision.id} plain={artifactGate === adjudicationGate ? plain : null} />}
    {artifactGate !== adjudicationGate && artifactGate && plain &&
      <section className="or-artifact-decision-bar" data-testid="or-artifact-gate-actions">
        <div><strong>{plain.copy.title}</strong><p>{plain.copy.description}</p></div>
        <GateDecisionActions gate={artifactGate} artifactRevisionId={plain.artifact_revision_id} />
      </section>}
  </>;
}
