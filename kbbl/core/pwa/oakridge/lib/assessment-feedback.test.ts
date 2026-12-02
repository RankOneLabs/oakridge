import { expect, it } from "vitest";
import {
  assessmentApproval, assessmentArtifact, assessmentStatus, dispatchedStatus, followUpRejection, progressLabels,
  proposalRejection, reassessmentStatus, recordedDecision, unrelatedDecision,
} from "../__fixtures__/assessment-review";
import type { OperatorAssessmentRead } from "../operator-contracts/projections/assessment-status";
import type { OperatorProjectedWorker } from "../operator-contracts/projections/unit-view";
import { selectAssessmentAgents, selectAssessmentDecisionHistory, selectAssessmentFeedbackItems, selectAssignmentProgressLabel, selectFeedbackRejections } from "./assessment-feedback";

function feedbackItem(status: OperatorAssessmentRead = assessmentStatus()) {
  const artifact = assessmentArtifact();
  return selectAssessmentFeedbackItems({
    status, body: artifact.revisions[0]?.body, proposal_paths: artifact.proposal_paths ?? [], workers: artifact.projected_workers ?? [],
  })[0];
}

it("marks an unresolved proposal as undecided", () => {
  expect(feedbackItem()?.disposition).toBe("undecided");
});

it("marks a resolved item with assignments as dispatched", () => {
  expect(feedbackItem(dispatchedStatus("awaiting_update"))?.disposition).toBe("dispatched");
});

it("marks a resolved proposal with no assignment as rejected", () => {
  expect(feedbackItem(assessmentStatus({ unresolved_proposals: [] }))?.disposition).toBe("rejected");
});

it("marks undispatched operator feedback as undecided", () => {
  const status = assessmentStatus({ unresolved_proposals: [], item_sources: [
    { item: "p1", origin: "operator", proposal_key: null, instruction: "Operator correction" },
  ] });
  expect(feedbackItem(status)?.disposition).toBe("undecided");
});

it("uses the recorded instruction and no evidence for a carried-over item", () => {
  expect(feedbackItem(reassessmentStatus("assessor_verified"))).toMatchObject({ instruction: "Carry over this correction", evidence: null });
});

it("uses the keyed proposal's instruction and citation from the body", () => {
  expect(feedbackItem()).toMatchObject({
    instruction: "Fix the regression", evidence: { revision_id: "build:1", pointer: "/files/regression.ts" },
  });
});

it("flags an item with an assignment returned for update", () => {
  expect(feedbackItem(dispatchedStatus("returned_for_update"))?.is_returned_for_update).toBe(true);
});

it.each(progressLabels)("labels %s as %s", (progress, label) => {
  expect(selectAssignmentProgressLabel(progress)).toBe(label);
});

it("keeps the latest proposal rejection reason by item", () => {
  const previous = { ...proposalRejection, created_at: "2026-07-01T09:00:00Z", reason: "Earlier reason." };
  expect(selectFeedbackRejections([proposalRejection, previous]).by_item.get("rejected")?.reason).toBe("Already covered.");
});

it("keeps follow-up rejection reasons by assignment in time order", () => {
  const previous = { ...followUpRejection, created_at: "2026-07-01T09:00:00Z", reason: "Earlier reason." };
  const { by_assignment } = selectFeedbackRejections([followUpRejection, previous]);
  expect(by_assignment.get("a1")?.map(({ reason }) => reason)).toEqual(["Earlier reason.", "Follow-up is outside scope."]);
});

it("offers only agent workers as dispatch recipients", () => {
  const builder: OperatorProjectedWorker = { key: "builder", label: "Builder", kind: "agent" };
  expect(selectAssessmentAgents([builder, { key: "pr_watch", label: "PR watch", kind: "code" }])).toEqual([builder]);
});

it("keeps decisions targeting, reviewing, or approving an assessment revision in order", () => {
  const targeted = recordedDecision({ reviewed_revision_id: null });
  const dispatch = { ...unrelatedDecision, review: "assessment_review", decision: "request_build_changes", reviewed_revision_id: "assessment:1" };
  expect(selectAssessmentDecisionHistory({
    recorded_decisions: [targeted, dispatch, assessmentApproval, unrelatedDecision],
    revision_ids: new Set(["assessment:1", "assessment:2"]),
  })).toEqual([targeted, dispatch, assessmentApproval]);
});
