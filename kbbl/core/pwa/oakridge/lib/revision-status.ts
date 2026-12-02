import type { ArtifactRevisionStatus } from "../artifact-types";
import type { OperatorRevisionDecision } from "../operator-contracts/projections/unit-view";

export function selectRevisionStatus(
  revision_id: string,
  decisions: readonly Pick<OperatorRevisionDecision, "target_revision_id" | "effect" | "approved_assessment_revision_id">[],
): ArtifactRevisionStatus {
  if (decisions.some((decision) => decision.target_revision_id === revision_id && decision.effect === "request_changes")) return "rejected";
  if (decisions.some((decision) => decision.approved_assessment_revision_id === revision_id
    || (decision.target_revision_id === revision_id && decision.effect === "approve"))) return "approved";
  return "draft";
}
