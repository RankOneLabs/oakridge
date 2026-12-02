import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { RunDetailView } from "../views/RunDetailView";
import { useStore } from "../../state/store";
import type { SessionSnapshot } from "../../types";
import type { RunDetail, RunSessionAttempt } from "../run-types";
import { writeStoredRunWorkspace } from "../lib/run-workspace-storage";
import type { Sid } from "../../lib/ids";
import { handoffAttempt, handoffUnit } from "../__fixtures__/read-models";
import type { OperatorUnitView } from "../operator-contracts/projections/unit-view";
import { EventSourceStub } from "./run-pane-fixtures";

const run: RunDetail = {
  id: "run-removal", title: "Removal regression", repository_keys: [],
  workflow_name: "dev_flow_v2", status: "parked", is_stuck: false,
  parked_count: 0, updated_at: "2026-09-01T00:00:00Z", stages: [],
};
const attempts: RunSessionAttempt[] = ["deleted", "existing"].map((session_id, index) => ({
  work_order_id: `work-${index}`, session_id, stage_instance_id: "stage",
  stage_key: "build", unit_id: "unit", reason: "initial",
  work_order_state: "completed", created_at: "2026-09-01T00:00:00Z",
  completed_at: null, executor_health_kind: null, cleanup_state: "complete",
}));
const units: OperatorUnitView[] = [handoffUnit({
  run_id: run.id, unit_id: "run-removal/build/unit", stage: "build", unit_key: "unit", collection_key: "unit",
  attempts: attempts.map(({ session_id, work_order_id }, index) => handoffAttempt({
    id: work_order_id, unit_id: "run-removal/build/unit", worker: "builder", number: index + 1,
    status: "succeeded", mode: "initial", cause: { kind: "missing" }, kbbl_session_id: session_id, is_current: index === 1,
  })),
})];
const existing: SessionSnapshot = {
  sid: "existing", name: "existing", agentProfile: "codex", status: "idle",
  source: "acp", lastActivityTs: "2026-09-01T00:00:00Z", createdAt: "2026-09-01T00:00:00Z",
  artifactId: null, projectWorkdir: "/repo", worktreePath: "/repo",
  worktreeBranch: null, worktreeBaseRef: null, requestedModel: null,
  requestedEffort: null, endReason: null, fencedBy: null,
  archivedAt: null, pendingPermissionCount: 0, workflow: null,
};

beforeEach(() => {
  Element.prototype.scrollTo = () => {};
  vi.stubGlobal("EventSource", EventSourceStub);
  useStore.setState(useStore.getInitialState());
  localStorage.clear();
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    const body = url.includes("/units?") ? units : url.endsWith("/sessions") ? attempts : url.endsWith("/gates") ? [] : run;
    return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  useStore.setState(useStore.getInitialState());
  localStorage.clear();
});

const renderRun = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(["oakridge", "run", run.id], run);
  client.setQueryData(["oakridge", "run", run.id, "sessions"], attempts);
  client.setQueryData(["oakridge", "run", run.id, "units"], units);
  client.setQueryData(["oakridge", "run", run.id, "gates"], []);
  return render(
  <QueryClientProvider client={client}>
    <RunDetailView runId={run.id} routePane={null} onBack={() => {}} />
  </QueryClientProvider>,
  );
};
const visibleSessions = () => screen.queryAllByTestId("or-sidebar-session")
  .map((row) => row.getAttribute("data-session-id"));

it("on a fresh page hides previously deleted sessions and drops their saved panes", async () => {
  writeStoredRunWorkspace(run.id, {
    primary: { kind: "session", session_id: "deleted" as Sid }, secondary: null,
  });
  useStore.getState().applySnapshot([existing]);
  renderRun();
  await screen.findByTestId("or-run-workspace");
  expect(visibleSessions()).toEqual(["existing"]);
  expect(screen.queryByTestId("or-run-pane-session")).toBeNull();
  expect(screen.getByTestId("or-sidebar-session-attempt").textContent).toBe("attempt 2 of 2");
});

it("does not infer deletion before inventory arrives, then reconciles the first snapshot", async () => {
  renderRun();
  await screen.findByTestId("or-run-workspace");
  expect(visibleSessions()).toEqual(["deleted", "existing"]);
  act(() => { useStore.getState().applySnapshot([existing]); });
  await waitFor(() => expect(visibleSessions()).toEqual(["existing"]));
});

it("removes sessions deleted by another client after the page has loaded", async () => {
  useStore.getState().applySnapshot([existing]);
  renderRun();
  await screen.findByTestId("or-run-workspace");
  act(() => { useStore.getState().applySnapshot([]); });
  await waitFor(() => expect(visibleSessions()).toEqual([]));
});

it("ends a session from the run sidebar without purging its record", async () => {
  useStore.getState().applySnapshot([existing]);
  renderRun();
  const end = await screen.findByTestId("or-sidebar-session-end");
  expect(end.textContent).toBe("×");
  fireEvent.click(end);
  fireEvent.click(end);
  await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledWith("/sessions/existing?archive=true", { method: "DELETE" }));
  expect(screen.queryByTestId("or-sidebar-session-remove")).toBeNull();
});

it("keeps × on an ended session and hides its row after archiving", async () => {
  useStore.getState().applySnapshot([{ ...existing, status: "ended" }]);
  renderRun();
  const end = await screen.findByTestId("or-sidebar-session-end");
  fireEvent.click(end);
  fireEvent.click(end);
  await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledWith("/sessions/existing?archive=true", { method: "DELETE" }));
  await waitFor(() => expect(visibleSessions()).toEqual([]));
  expect(useStore.getState().sessions.get("existing" as Sid)?.archivedAt).not.toBeNull();
  fireEvent.click(screen.getByTestId("or-sidebar-archived-toggle"));
  expect(visibleSessions()).toEqual(["existing"]);
  expect(screen.getByTestId("or-sidebar-session-archived").textContent).toBe("archived");
  fireEvent.click(screen.getByTestId("or-sidebar-session"));
  expect(screen.getByTestId("or-run-pane-session").getAttribute("data-session-id")).toBe("existing");
  expect(screen.getByText("Resume in new session")).toBeTruthy();
});

it("keeps Show all and disabled Hide ended together with no eligible sessions", async () => {
  useStore.getState().applySnapshot([existing]);
  renderRun();
  const controls = await screen.findByTestId("or-sidebar-session-controls");
  expect(controls.contains(screen.getByTestId("or-sidebar-archived-toggle"))).toBe(true);
  expect(controls.contains(screen.getByTestId("or-sidebar-hide-ended"))).toBe(true);
  expect(screen.getByTestId("or-sidebar-archived-toggle").getAttribute("aria-pressed")).toBe("false");
  expect(screen.getByTestId("or-sidebar-hide-ended").textContent).toBe("Hide 0 ended sessions");
  expect((screen.getByTestId("or-sidebar-hide-ended") as HTMLButtonElement).disabled).toBe(true);
});

it("confirms only this run's ended sessions and reports successes beside refusals", async () => {
  const workflow = { runId: run.id, unitId: "unit", worker: "builder" };
  useStore.getState().applySnapshot([
    { ...existing, sid: "deleted", status: "ended", workflow },
    { ...existing, status: "failed", workflow },
    { ...existing, sid: "active", workflow },
    { ...existing, sid: "other", status: "ended", workflow: { ...workflow, runId: "other-run" } },
  ]);
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    if (init?.method === "DELETE") return String(input).includes("/existing?")
      ? new Response(JSON.stringify({ error: "refused by authority" }), { status: 409 })
      : new Response("{}");
    const url = String(input);
    return new Response(JSON.stringify(url.includes("/units?") ? units : url.endsWith("/sessions") ? attempts : url.endsWith("/gates") ? [] : run));
  });
  renderRun();
  const button = await screen.findByTestId("or-sidebar-hide-ended");
  expect(button.textContent).toBe("Hide 2 ended sessions");
  fireEvent.click(button);
  expect(button.textContent).toBe("Confirm hide 2 ended sessions");
  expect(vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === "DELETE")).toHaveLength(0);
  fireEvent.click(button);
  await waitFor(() => expect(screen.getByTestId("or-sidebar-hide-ended-outcome").textContent).toBe("Archived 1 of 2: deleted."));
  expect(screen.getByRole("alert").textContent).toContain("existing: refused by authority");
  expect(vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === "DELETE").map(([url]) => String(url)).sort()).toEqual(["/sessions/deleted?archive=true", "/sessions/existing?archive=true"]);
});

it("shows archived count and rows only after Show all is pressed", async () => {
  useStore.getState().applySnapshot([{ ...existing, archivedAt: "now" }, { ...existing, sid: "deleted", archivedAt: "now" }]);
  renderRun();
  await screen.findByTestId("or-sidebar-session-controls");
  expect(screen.getByText("(2 archived)")).toBeTruthy();
  expect(visibleSessions()).toEqual([]);
  fireEvent.click(screen.getByTestId("or-sidebar-archived-toggle"));
  expect(screen.getByTestId("or-sidebar-archived-toggle").getAttribute("aria-pressed")).toBe("true");
  expect(visibleSessions()).toEqual(["deleted", "existing"]);
});

it("marks the primary session and shows its attempt stage in the pane header", async () => {
  useStore.getState().applySnapshot([{ ...existing, worktreeBranch: "kbbl/cohort-x", workflow: { runId: run.id, unitId: "unit", worker: "builder" } }]);
  renderRun();
  fireEvent.click(await screen.findByTestId("or-sidebar-session"));
  expect(screen.getByTestId("or-sidebar-session").getAttribute("data-pane-selection")).toBe("primary");
  expect(screen.getByTestId("session-stage").textContent).toBe("build");
  fireEvent.click(screen.getByTestId("or-sidebar-pane-overview"));
  expect(screen.getByTestId("or-sidebar-pane-overview").getAttribute("data-pane-selection")).toBe("primary");
});

// Workspace fixtures isolate the separately tested usage query.
vi.mock("../hooks/useRunUsage", () => ({ useRunUsage: () => ({ isPending: true, isError: false }) }));
