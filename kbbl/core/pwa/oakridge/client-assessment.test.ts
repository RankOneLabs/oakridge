import { afterEach, expect, it, vi } from "vitest";
import { assessmentHistory, followUpRejection, json, proposalRejection } from "./__fixtures__/assessment-review";
import { readAssessmentFeedbackDispositions, type AssessmentAddress } from "./client-assessment";
import type { OperatorEventHistory } from "./operator-contracts/projections/history-view";
import type { OperatorRecordedFeedbackDisposition } from "./operator-contracts/storage/read-store";

const address: AssessmentAddress = { run: "run-1", unit: "run-1/cohort", artifact: "assessment" };

function historyEvent(id: string, dispositions: readonly OperatorRecordedFeedbackDisposition[] = []): OperatorEventHistory {
  const [event] = assessmentHistory(dispositions).events;
  if (!event) throw new Error("Expected a history event fixture");
  return { ...event, id };
}

function historyPage(events: readonly OperatorEventHistory[], next_cursor: string | null) {
  return json({ unit_id: address.unit, events, next_cursor });
}

afterEach(() => vi.restoreAllMocks());

it("loads every history page once and stops at the cached event on the next poll", async () => {
  const newest = historyEvent("event-2");
  const old = historyEvent("event-1", [proposalRejection]);
  const recent = historyEvent("event-3", [followUpRejection]);
  const fetch = vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(historyPage([newest], "older"))
    .mockResolvedValueOnce(historyPage([old], null))
    .mockResolvedValueOnce(historyPage([recent, newest], "older"));

  const cached = await readAssessmentFeedbackDispositions(address);
  const refreshed = await readAssessmentFeedbackDispositions(address, cached);

  expect(cached).toEqual({ newest_event_id: newest.id, dispositions: [proposalRejection] });
  expect(refreshed).toEqual({ newest_event_id: recent.id, dispositions: [followUpRejection, proposalRejection] });
  expect(fetch.mock.calls.map(([url]) => new URL(String(url), "http://localhost").search)).toEqual([
    "?limit=100", "?limit=100&cursor=older", "?limit=100",
  ]);
});

it("fetches additional recent pages when the cached event is absent from the first page", async () => {
  const newest = historyEvent("event-4");
  const recent = historyEvent("event-3", [followUpRejection]);
  const cachedEvent = historyEvent("event-2", [proposalRejection]);
  const fetch = vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(historyPage([newest], "recent"))
    .mockResolvedValueOnce(historyPage([recent, cachedEvent], "older"));

  const refreshed = await readAssessmentFeedbackDispositions(address, {
    newest_event_id: cachedEvent.id, dispositions: [proposalRejection],
  });

  expect(refreshed).toEqual({ newest_event_id: newest.id, dispositions: [followUpRejection, proposalRejection] });
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("rebuilds history if the cached event is gone", async () => {
  const newest = historyEvent("event-3", [followUpRejection]);
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(historyPage([newest], null));

  const refreshed = await readAssessmentFeedbackDispositions(address, {
    newest_event_id: "removed-event", dispositions: [proposalRejection],
  });

  expect(refreshed).toEqual({ newest_event_id: newest.id, dispositions: [followUpRejection] });
});
