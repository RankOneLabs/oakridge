import { parseUnitHistory } from "./adapters/activity";
import type { OperatorRecordedFeedbackDisposition } from "./operator-contracts/storage/read-store";
import { oakridgeGet, oakridgePost, unitPath } from "./client-http";
import type { OperatorAssessmentRead } from "./operator-contracts/projections/assessment-status";
import type { OperatorAuthorizeFeedbackRequest, OperatorCreateFeedbackRequest, OperatorDecideAssessmentRequest } from "./operator-contracts/http/ingress";

export interface AssessmentAddress {
  readonly run: string;
  readonly unit: string;
  readonly artifact: string;
}

const assessmentPath = (address: AssessmentAddress): string =>
  `${unitPath(address.run, address.unit)}/assessments/${encodeURIComponent(address.artifact)}`;

export const readAssessmentStatus = (address: AssessmentAddress): Promise<OperatorAssessmentRead> =>
  oakridgeGet(`${assessmentPath(address)}/status`);

export async function readAssessmentFeedbackDispositions(address: AssessmentAddress): Promise<readonly OperatorRecordedFeedbackDisposition[]> {
  const dispositions: OperatorRecordedFeedbackDisposition[] = [];
  let cursor: string | null = null;
  do {
    const params = new URLSearchParams({ limit: "100" });
    if (cursor !== null) params.set("cursor", cursor);
    const path = `${unitPath(address.run, address.unit)}/history?${params}`;
    const page = parseUnitHistory(await oakridgeGet(path));
    if (!page.ok) throw new Error(`oakridge ${path}: ${page.error.detail}`);
    if (page.value.unit_id !== address.unit) throw new Error(`oakridge ${path}: history returned the wrong unit`);
    dispositions.push(...page.value.events.flatMap((event) => event.feedback_dispositions ?? []));
    cursor = page.value.next_cursor;
  } while (cursor !== null);
  return dispositions;
}

export const decideAssessment = (address: AssessmentAddress, review: string, command: OperatorDecideAssessmentRequest) =>
  oakridgePost(`${unitPath(address.run, address.unit)}/reviews/${encodeURIComponent(review)}/decide`, command);

export const createAssessmentFeedback = (address: AssessmentAddress, command: OperatorCreateFeedbackRequest) =>
  oakridgePost(`${assessmentPath(address)}/feedback`, command);

export const authorizeAssessmentFeedback = (address: AssessmentAddress, command: OperatorAuthorizeFeedbackRequest) =>
  oakridgePost(`${unitPath(address.run, address.unit)}/feedback/${encodeURIComponent(command.item)}/authorizations`, command);
