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

export interface AssessmentFeedbackHistory {
  readonly newest_event_id: string | null;
  readonly dispositions: readonly OperatorRecordedFeedbackDisposition[];
}

const assessmentPath = (address: AssessmentAddress): string =>
  `${unitPath(address.run, address.unit)}/assessments/${encodeURIComponent(address.artifact)}`;

export const readAssessmentStatus = (address: AssessmentAddress): Promise<OperatorAssessmentRead> =>
  oakridgeGet(`${assessmentPath(address)}/status`);

export async function readAssessmentFeedbackDispositions(
  address: AssessmentAddress, previous?: AssessmentFeedbackHistory,
): Promise<AssessmentFeedbackHistory> {
  const dispositions: OperatorRecordedFeedbackDisposition[] = [];
  let newest_event_id: string | null = null;
  let cursor: string | null = null;
  do {
    const params = new URLSearchParams({ limit: "100" });
    if (cursor !== null) params.set("cursor", cursor);
    const path = `${unitPath(address.run, address.unit)}/history?${params}`;
    const page = parseUnitHistory(await oakridgeGet(path));
    if (!page.ok) throw new Error(`oakridge ${path}: ${page.error.detail}`);
    if (page.value.unit_id !== address.unit) throw new Error(`oakridge ${path}: history returned the wrong unit`);
    const events = page.value.events;
    newest_event_id ??= events[0]?.id ?? null;
    // History is newest first. When the cached event is reached, reuse the older dispositions.
    const cachedIndex = previous ? events.findIndex(({ id }) => id === previous.newest_event_id) : -1;
    const newEvents = cachedIndex < 0 ? events : events.slice(0, cachedIndex);
    dispositions.push(...newEvents.flatMap((event) => event.feedback_dispositions ?? []));
    if (previous && cachedIndex >= 0) {
      if (newest_event_id === previous.newest_event_id) return previous;
      return { newest_event_id, dispositions: [...dispositions, ...previous.dispositions] };
    }
    cursor = page.value.next_cursor;
  } while (cursor !== null);
  // If the cached event is gone, the full traversal has rebuilt the history.
  return { newest_event_id, dispositions };
}

export const decideAssessment = (address: AssessmentAddress, review: string, command: OperatorDecideAssessmentRequest) =>
  oakridgePost(`${unitPath(address.run, address.unit)}/reviews/${encodeURIComponent(review)}/decide`, command);

export const createAssessmentFeedback = (address: AssessmentAddress, command: OperatorCreateFeedbackRequest) =>
  oakridgePost(`${assessmentPath(address)}/feedback`, command);

export const authorizeAssessmentFeedback = (address: AssessmentAddress, command: OperatorAuthorizeFeedbackRequest) =>
  oakridgePost(`${unitPath(address.run, address.unit)}/feedback/${encodeURIComponent(command.item)}/authorizations`, command);
