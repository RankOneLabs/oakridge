import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";

import { RunDetailView } from "../views/RunDetailView";
import { ArtifactWorkspaceRedirectView } from "../views/ArtifactWorkspaceRedirectView";
import { SessionWorkspaceRedirectView } from "../views/SessionWorkspaceRedirectView";
import { runWorkspaceStorageKey } from "../lib/run-workspace-storage";
import { EventSourceStub, json, snapshotOf } from "./run-pane-fixtures";
import { useStore } from "../../state/store";
import { invalidateCachedRunUnits } from "../client";
import sample from "../__fixtures__/v2-adapter-sample.json";
import type { ArtifactId, Sid } from "../../lib/ids";
import { cohortUnits } from "../__fixtures__/read-models";
import { BUILD_ARTIFACT, BUILD_ARTIFACT_ID, type FailedRead, makeWorkspaceClient, makeWorkspaceFetch, PLAN_ARTIFACT_ID, RUN, UNITS, UPDATED_UNITS } from "./run-workspace-fixtures";

let failedRead: FailedRead = null;
function wrap(ui: ReactElement, seedUnits = true) {
  const client = makeWorkspaceClient(failedRead, seedUnits);
  return { client, ...render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>) };
}

function failRead(read: NonNullable<FailedRead>) {
  failedRead = read;
  const fallback = makeWorkspaceFetch();
  vi.mocked(fetch).mockImplementation((input) => String(input).includes("/units?")
    ? Promise.resolve(json({ error: "backend unavailable" }, 500)) : fallback(input));
}

const renderWorkspace = (runId = RUN.id, seedUnits = true) =>
  wrap(<RunDetailView runId={runId} routePane={null} onBack={() => {}} />, seedUnits);

beforeEach(() => {
  failedRead = null;
  vi.spyOn(globalThis, "fetch").mockImplementation(makeWorkspaceFetch());
  localStorage.clear();
  history.replaceState(null, "", window.location.pathname);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  useStore.setState(useStore.getInitialState());
  vi.restoreAllMocks();
  invalidateCachedRunUnits(null);
  failedRead = null;
  localStorage.clear();
});

describe("the run route", () => {
  it("renders the identity header, the sidebar and the overview pane", async () => {
    renderWorkspace();

    expect((await screen.findByTestId("or-run-identity-title")).textContent).toBe("Ship the run command center");
    expect(screen.getByTestId("or-run-identity-status").textContent).toBe("parked");
    expect(screen.getByTestId("or-run-identity-parked").textContent).toBe("2 parked");
    expect(screen.getByTestId("or-sidebar-sessions")).toBeTruthy();
    expect(screen.getByTestId("or-sidebar-artifacts")).toBeTruthy();
    expect(screen.getByTestId("or-run-overview")).toBeTruthy();
  });

  it("applies exactly one enumerated accent class and no inline colour", async () => {
    renderWorkspace();
    const workspace = await screen.findByTestId("or-run-workspace");

    const accents = Array.from(workspace.classList).filter((name) =>
      name.startsWith("or-run-accent--"),
    );
    expect(accents).toHaveLength(1);
    expect(workspace.getAttribute("style")).toBeNull();
  });

  it("lists every session of the run with its state and attempt label", async () => {
    renderWorkspace();

    const [plan, build] = (await screen.findAllByTestId("or-sidebar-unit-group")).map((group) => within(group));
    expect(plan.getByTestId("or-sidebar-unit-heading").textContent).toBe("plan");
    expect(plan.getByTestId("or-sidebar-session-state").textContent).toBe("succeeded");
    expect(build.getByTestId("or-sidebar-unit-heading").textContent).toBe("build · c1");
    expect(build.getAllByTestId("or-sidebar-session-state").map((el) => el.textContent)).toEqual(["failed", "Builder working"]);
    expect(build.getAllByTestId("or-sidebar-session-attempt").map((el) => el.textContent)).toEqual(["attempt 1 of 2", "attempt 2 of 2"]);
    expect(build.getAllByTestId("or-sidebar-session-superseded")).toHaveLength(1);
    expect(build.getAllByTestId("or-sidebar-session-current")).toHaveLength(1);
    expect(build.getAllByTestId("or-sidebar-session-action-required")).toHaveLength(1);
  });
});

describe("opening a pane from the sidebar", () => {
  it("shows recorded operator actions only in their workspace pane", async () => {
    const history = "The change was already applied.";
    const client = makeWorkspaceClient();
    client.setQueryData(["oakridge", "run", RUN.id, "activity"], { events: [], dispositions: [{
      decision_id: "decision", kind: "proposal_rejected", reason: history, actor: "operator", created_at: "2026-10-01T09:00:00Z",
    }] });
    render(<QueryClientProvider client={client}><RunDetailView runId={RUN.id} routePane={null} onBack={() => {}} /></QueryClientProvider>);
    await screen.findByTestId("or-run-overview");
    expect(screen.queryByText(history)).toBeNull();
    fireEvent.click(screen.getByTestId("or-sidebar-pane-operator-actions"));
    expect(await screen.findByText(history)).toBeTruthy();
    fireEvent.click(screen.getByTestId("or-sidebar-pane-overview"));
    expect(screen.queryByText(history)).toBeNull();
  });

  it("filters artifact rows and restores them when All is selected", async () => {
    renderWorkspace();
    const filter = await screen.findByTestId("or-sidebar-artifact-filter");
    expect(screen.getAllByTestId("or-sidebar-artifact")).toHaveLength(2);

    fireEvent.change(filter, { target: { value: "record" } });
    expect(screen.getAllByTestId("or-sidebar-artifact").map((row) => row.getAttribute("data-artifact-id"))).toEqual([BUILD_ARTIFACT_ID]);

    fireEvent.change(filter, { target: { value: "all" } });
    expect(screen.getAllByTestId("or-sidebar-artifact")).toHaveLength(2);
  });

  it("changes the pane rather than navigating away", async () => {
    renderWorkspace();
    const hashBefore = window.location.hash;
    const rows = await screen.findAllByTestId("or-sidebar-artifact");

    fireEvent.click(rows[0]);

    await waitFor(() => expect(screen.getByTestId("or-run-pane-primary")).toBeTruthy());
    expect(screen.queryByTestId("or-run-overview")).toBeNull();
    expect(window.location.hash).toBe(hashBefore);
  });

  it("opens usage as a sidebar pane alongside overview, stages and grading", async () => {
    renderWorkspace();
    fireEvent.click(await screen.findByTestId("or-sidebar-pane-usage"));

    const pane = await screen.findByTestId("or-run-pane-primary");
    expect(within(pane).getByRole("region", { name: "Run usage" })).toBeTruthy();
    expect(screen.queryByTestId("or-run-overview")).toBeNull();
  });
});

describe("twin view", () => {
  const openTwin = async () => {
    renderWorkspace();
    fireEvent.click(await screen.findByTestId("or-sidebar-pane-list-twin"));
    await waitFor(() => expect(screen.getByTestId("or-run-pane-secondary")).toBeTruthy());
  };

  it("renders the overview beside the stage list", async () => {
    await openTwin();

    expect(screen.getByTestId("or-run-panes").getAttribute("data-twin")).toBe("true");
    expect(screen.getByTestId("or-run-overview")).toBeTruthy();
  });

  it("swaps the panes when one is sent to the other side", async () => {
    await openTwin();

    fireEvent.click(screen.getByTestId("or-run-pane-move-primary"));

    await waitFor(() =>
      expect(screen.getByTestId("or-run-pane-secondary").getAttribute("aria-label")).toBe(
        "Overview pane",
      ),
    );
  });

  it("closes the secondary pane", async () => {
    await openTwin();

    fireEvent.click(screen.getByTestId("or-run-pane-close-secondary"));

    await waitFor(() => expect(screen.queryByTestId("or-run-pane-secondary")).toBeNull());
  });

  it("promotes the secondary when the primary closes", async () => {
    await openTwin();

    fireEvent.click(screen.getByTestId("or-run-pane-close-primary"));

    await waitFor(() => expect(screen.queryByTestId("or-run-pane-secondary")).toBeNull());
    expect(screen.getByTestId("or-run-pane-primary").getAttribute("aria-label")).toBe("Stages pane");
  });

  it("collapses to a single pane from the sidebar", async () => {
    await openTwin();

    fireEvent.click(screen.getByTestId("or-sidebar-collapse"));

    await waitFor(() => expect(screen.queryByTestId("or-run-pane-secondary")).toBeNull());
  });
});

describe("legacy deep links converge on the workspace URL", () => {
  it("resolves an artifact to its run and replaces the hash", async () => {
    wrap(<ArtifactWorkspaceRedirectView artifactId={PLAN_ARTIFACT_ID as ArtifactId} onBack={() => {}} />);

    await waitFor(() => expect(window.location.hash).toBe(`#oakridge/run/run-1/artifact/${encodeURIComponent(PLAN_ARTIFACT_ID)}`));
  });

  it("resolves a session to its run and replaces the hash", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/runs?")) return json({ items: [{ ...sample.run, run_id: "run-1" }], next_cursor: null });
      if (url.includes("/units?")) return json(UNITS);
      throw new Error(`unexpected v2 request ${url}`);
    });

    wrap(<SessionWorkspaceRedirectView sessionId={"sid-c1" as Sid} onBack={() => {}} />);

    await waitFor(() => expect(window.location.hash).toBe("#oakridge/run/run-1/session/sid-c1"));
  });

  it("shows a not-found state for a session that belongs to no run", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => json({ items: [], next_cursor: null }));

    wrap(<SessionWorkspaceRedirectView sessionId={"sid-orphan" as Sid} onBack={() => {}} />);

    expect(await screen.findByTestId("or-session-not-in-run")).toBeTruthy();
  });

  it("shows an error rather than 'belongs to no run' when the lookup itself fails", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => json({ error: "down" }, 500));

    wrap(<SessionWorkspaceRedirectView sessionId={"sid-c1" as Sid} onBack={() => {}} />);

    expect(await screen.findByTestId("or-session-redirect-error")).toBeTruthy();
    expect(screen.queryByTestId("or-session-not-in-run")).toBeNull();
  });
});

describe("a read the workspace cannot complete", () => {
  it("opens the run anyway when the sessions read fails", async () => {
    failRead("sessions");

    renderWorkspace();

    expect(await screen.findByTestId("or-run-overview")).toBeTruthy();
    expect(screen.queryByTestId("or-run-workspace-loading")).toBeNull();
  });

  it("says the gate status is unavailable instead of that no gate is open", async () => {
    failRead("gates");

    renderWorkspace();

    expect(await screen.findByTestId("or-overview-gates-unavailable")).toBeTruthy();
    expect(screen.queryByTestId("or-overview-no-gates")).toBeNull();
    expect(screen.queryByTestId("or-overview-no-awaiting")).toBeNull();
  });

  it("marks the sidebar's action state unknown rather than dropping the markers silently", async () => {
    failRead("gates");

    renderWorkspace();

    expect(await screen.findByTestId("or-sidebar-sessions-gates-unavailable")).toBeTruthy();
    expect(screen.queryByTestId("or-sidebar-session-action-required")).toBeNull();
  });

  it("says the session list is unavailable rather than that the run has none", async () => {
    failRead("sessions");

    renderWorkspace();

    expect(await screen.findByTestId("or-sidebar-sessions-unavailable")).toBeTruthy();
    expect(screen.queryByTestId("or-sidebar-sessions-empty")).toBeNull();
  });

  it("says the overview cannot tell what is executing, rather than that nothing is", async () => {
    failRead("sessions");

    renderWorkspace();

    expect(await screen.findByTestId("or-overview-current-session-unavailable")).toBeTruthy();
    expect(screen.queryByTestId("or-overview-no-current-session")).toBeNull();
  });

  it("does not let an intact gate list claim nothing is waiting on a decision", async () => {
    failRead("sessions");

    renderWorkspace();

    expect(await screen.findByTestId("or-overview-gate")).toBeTruthy();
    expect(screen.getByTestId("or-overview-awaiting-sessions-unavailable")).toBeTruthy();
    expect(screen.queryByTestId("or-overview-no-awaiting")).toBeNull();
  });

  it("validates the arrangement once a failed sessions read recovers", async () => {
    localStorage.setItem(
      runWorkspaceStorageKey("run-1"),
      JSON.stringify({ primary: { kind: "session", session_id: "sid-gone" }, secondary: null }),
    );
    vi.stubGlobal("EventSource", EventSourceStub);
    let sessionsAnswer = false;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/units?")) return sessionsAnswer ? json(UNITS) : json({ error: "backend unavailable" }, 500);
      return json([]);
    });

    failedRead = "sessions";
    const { client } = renderWorkspace();
    expect((await screen.findByTestId("or-run-pane-primary")).getAttribute("aria-label")).toBe("Session pane");

    sessionsAnswer = true;
    await client.refetchQueries({ queryKey: ["oakridge", "run", "run-1", "sessions"] });

    await waitFor(() => expect(screen.getByTestId("or-run-overview")).toBeTruthy());
    await waitFor(() => expect(localStorage.getItem(runWorkspaceStorageKey("run-1"))).not.toContain("sid-gone"));
  });

  it("keeps a stored session pane, and its storage entry, through a failed sessions read", async () => {
    const stored = JSON.stringify({
      primary: { kind: "session", session_id: "sid-c1-prior" },
      secondary: null,
    });
    localStorage.setItem(runWorkspaceStorageKey("run-1"), stored);
    vi.stubGlobal("EventSource", EventSourceStub);
    failRead("sessions");

    renderWorkspace();

    expect((await screen.findByTestId("or-run-pane-primary")).getAttribute("aria-label")).toBe("Session pane");
    expect(localStorage.getItem(runWorkspaceStorageKey("run-1"))).toContain("sid-c1-prior");
  });
});

describe("restoring an arrangement", () => {
  it("persists the arrangement so a reload brings the panes back", async () => {
    const first = renderWorkspace();
    fireEvent.click(await screen.findByTestId("or-sidebar-pane-list-twin"));
    await waitFor(() => expect(localStorage.getItem(runWorkspaceStorageKey("run-1"))).toContain("list"));
    first.unmount();

    renderWorkspace();

    await waitFor(() => expect(screen.getByTestId("or-run-pane-secondary")).toBeTruthy());
  });

  it("keeps each run's arrangement to itself", async () => {
    localStorage.setItem(
      runWorkspaceStorageKey("run-1"),
      JSON.stringify({ primary: { kind: "overview" }, secondary: { kind: "list" } }),
    );

    renderWorkspace("run-2");

    await waitFor(() => expect(screen.getByTestId("or-run-pane-primary")).toBeTruthy());
    expect(screen.queryByTestId("or-run-pane-secondary")).toBeNull();
  });

  it("falls back to the overview and prunes when the stored pane is gone", async () => {
    localStorage.setItem(
      runWorkspaceStorageKey("run-1"),
      JSON.stringify({ primary: { kind: "artifact", artifact_id: "art-deleted" }, secondary: null }),
    );

    renderWorkspace();

    expect(await screen.findByTestId("or-run-overview")).toBeTruthy();
    expect(localStorage.getItem(runWorkspaceStorageKey("run-1"))).not.toContain("art-deleted");
  });
});

// Workspace fixtures isolate the separately tested usage query.
vi.mock("../hooks/useRunUsage", () => ({ useRunUsage: () => ({ isPending: true, isError: false }) }));

describe("sidebar unit updates", () => {
  it("refreshes the handoff, workflow state and latest artifact from one units update", async () => {
    const { client } = renderWorkspace();
    const build = within((await screen.findAllByTestId("or-sidebar-unit-group"))[1]);
    const artifact = within(screen.getAllByTestId("or-sidebar-artifact")[1]);
    client.setQueryData(["oakridge", "run", RUN.id, "units"], UPDATED_UNITS);

    expect(await build.findByText("Awaiting your decision on build_result")).toBeTruthy();
    expect(build.getAllByTestId("or-sidebar-session-state").map((el) => el.textContent)).toEqual(["failed", "succeeded"]);
    expect(artifact.getByText("v3")).toBeTruthy();
    expect(artifact.getByTestId("or-sidebar-artifact-state").textContent).toBe("in review");
  });

  it("polls the shared units path after ten seconds without requesting per-artifact data", async () => {
    vi.useFakeTimers();
    let currentUnits = UNITS;
    const fetchSpy = vi.mocked(fetch).mockImplementation(makeWorkspaceFetch(() => currentUnits));
    renderWorkspace(RUN.id, false);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });

    const unitReads = () => fetchSpy.mock.calls.filter(([url]) => String(url).includes("/units?"));
    expect(unitReads()).toHaveLength(1);
    currentUnits = cohortUnits(["a", "b", "c"]);
    await act(async () => { await vi.advanceTimersByTimeAsync(9_999); });
    expect(unitReads()).toHaveLength(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(unitReads()).toHaveLength(2);
    expect(screen.getAllByTestId("or-sidebar-unit-heading").map((heading) => heading.textContent))
      .toEqual(["cohort · a", "cohort · b", "cohort · c"]);
    // The overview pane also reads per-unit histories.
    const runReads = /\/runs\/run-1(?:\/units(?:\?|$|\/[^/]+\/history\?)|\/gates$|\/sessions$|$)/;
    expect(fetchSpy.mock.calls.map(([url]) => String(url)).filter((url) => !runReads.test(url))).toEqual([]);
  });

  it("scenario (g) keeps the latest artifact badge when the pane views an earlier revision", async () => {
    const { client } = renderWorkspace();
    client.setQueryData(["oakridge", "artifact", BUILD_ARTIFACT_ID], BUILD_ARTIFACT);
    const row = (await screen.findAllByTestId("or-sidebar-artifact"))[1];
    expect(row.getAttribute("data-artifact-id")).toBe(BUILD_ARTIFACT_ID);
    fireEvent.click(row);
    fireEvent.click(await screen.findByTestId("or-rev-tab-0"));
    expect(screen.getByTestId("or-revision-status").textContent).toBe("rejected");
    expect(within(row).getByText("v2")).toBeTruthy();
    expect(within(row).getByTestId("or-sidebar-artifact-state").textContent).toBe("draft");
  });

  it("opens and marks a session in primary and a second session via its twin button", async () => {
    vi.stubGlobal("EventSource", EventSourceStub);
    renderWorkspace();
    const [, build] = (await screen.findAllByTestId("or-sidebar-unit-group")).map((group) => within(group));
    const [prior, current] = build.getAllByTestId("or-sidebar-session");
    fireEvent.click(current);
    expect(current.getAttribute("data-pane-selection")).toBe("primary");
    fireEvent.click(build.getAllByTestId("or-sidebar-session-twin")[0]);
    expect(prior.getAttribute("data-pane-selection")).toBe("secondary");
    expect(within(screen.getByTestId("or-run-pane-secondary")).getByTestId("or-run-pane-session").getAttribute("data-session-id")).toBe("sid-c1-prior");
  });

  it("hides ended sessions across groups and keeps their artifacts and headings", async () => {
    useStore.getState().applySnapshot(["sid-plan", "sid-c1"].map((sid) => ({
      ...snapshotOf(sid), status: "ended", workflow: { runId: RUN.id, unitId: sid, worker: "builder" },
    })));
    renderWorkspace();
    const button = await screen.findByTestId("or-sidebar-hide-ended");
    expect(screen.getAllByTestId("or-sidebar-session-status").map((status) => status.textContent)).toEqual(["ended", "ended"]);
    expect(screen.getAllByTestId("or-sidebar-artifact-state").map((state) => state.textContent)).toEqual(["approved", "draft"]);
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(screen.queryAllByTestId("or-sidebar-session")).toHaveLength(0));
    expect(screen.getAllByTestId("or-sidebar-unit-heading")).toHaveLength(2);
    expect(screen.getByText("(2 archived)")).toBeTruthy();
  });
});
