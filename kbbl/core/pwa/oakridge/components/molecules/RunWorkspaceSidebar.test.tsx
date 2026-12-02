import { afterEach, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RunWorkspaceSidebar } from "./RunWorkspaceSidebar";
import { RunSidebarSessionRow } from "../organisms/RunSidebarSessionRow";
import { selectRunSidebar, selectSidebarArtifactsRead, type SidebarArtifactsRead, type SidebarArtifactRow } from "../../lib/run-sidebar";
import { OVERVIEW_PANE, type RunWorkspaceState } from "../../lib/run-workspace";
import { cohortUnits, HANDOFF_EXAMPLES as examples, handoffUnit } from "../../__fixtures__/read-models";
import { snapshotOf } from "../../__tests__/run-pane-fixtures";
import type { OperatorUnitView } from "../../operator-contracts/projections/unit-view";
import type { ArtifactId, Sid } from "../../../lib/ids";
import { useStore } from "../../../state/store";

afterEach(() => {
  cleanup();
  useStore.setState(useStore.getInitialState());
});

interface SidebarOptions {
  units: readonly OperatorUnitView[];
  archived?: string[];
  workspace?: RunWorkspaceState;
  artifacts?: SidebarArtifactsRead;
}

function renderSidebar({ units, archived = [], workspace = { primary: OVERVIEW_PANE, secondary: null }, artifacts = { kind: "loaded", rows: [] } }: SidebarOptions) {
  const sidebar = selectRunSidebar({
    units: { kind: "loaded", units }, gates: { kind: "loaded", gates: [] },
    archivedSessionIds: new Set(archived), purgedSessionIds: new Set(),
  });
  return render(<QueryClientProvider client={new QueryClient()}>
    <RunWorkspaceSidebar
      isOpen workspace={workspace} sidebar={sidebar}
      artifacts={artifacts} onOpenPane={() => {}} onCollapse={() => {}}
      hideEnded={{ eligibleCount: 0, isArmed: false, isPending: false, outcome: undefined, onPress() {} }}
      renderRow={(row, slots) => <RunSidebarSessionRow key={row.row_key} row={row} slots={slots} onOpen={() => {}} />}
    />
  </QueryClientProvider>);
}

it("marks primary session and secondary artifact rows by slot", () => {
  const artifact: SidebarArtifactRow = { artifact_id: "A" as ArtifactId, type_id: "test", artifact_kind: "record",
    stage_name: "build", revision_number: 1, label: "unit", review_state: "draft" };
  renderSidebar({ units: [examples.working], artifacts: { kind: "loaded", rows: [artifact] },
    workspace: { primary: { kind: "session", session_id: "sid-builder-1" as Sid }, secondary: { kind: "artifact", artifact_id: artifact.artifact_id } } });
  expect(screen.getByTestId("or-sidebar-session").getAttribute("data-pane-selection")).toBe("primary");
  expect(screen.getByTestId("or-sidebar-artifact").getAttribute("data-pane-selection")).toBe("secondary");
});

it("names second-pane buttons for distinct artifacts in the same unit and revision", () => {
  const result: SidebarArtifactRow = {
    artifact_id: "result" as ArtifactId, type_id: "build.build_result", artifact_kind: "record",
    stage_name: "build", revision_number: 1, label: "c1", review_state: "draft",
  };
  const report = { ...result, artifact_id: "report" as ArtifactId, type_id: "build.report" };
  renderSidebar({ units: [], artifacts: { kind: "loaded", rows: [result, report] } });

  expect(screen.getByRole("button", { name: "Open build result for build c1 v1 in the second pane" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Open report for build c1 v1 in the second pane" })).toBeTruthy();
});

it.each([
  ["pending", "Loading artifacts…"],
  ["unavailable", "Artifact list unavailable"],
] as const)("shows feedback for an artifact list whose units read is %s", (kind, message) => {
  renderSidebar({ units: [], artifacts: selectSidebarArtifactsRead({ kind }) });

  const section = within(screen.getByTestId("or-sidebar-artifacts"));
  expect(section.getByRole("status").textContent).toBe(message);
  expect(section.queryByTestId("or-sidebar-artifacts-empty")).toBeNull();
});

it("shows the artifact empty state after a successful read with no artifacts", () => {
  const units = [examples.working];
  renderSidebar({ units, artifacts: selectSidebarArtifactsRead({ kind: "loaded", units }) });

  expect(screen.getByTestId("or-sidebar-artifacts-empty").textContent).toBe("No artifacts released yet.");
});

it("shows dispatched feedback in the group and builder row but the assessor has succeeded", () => {
  renderSidebar({ units: [examples.revising_from_feedback] });
  expect(screen.getByTestId("or-sidebar-unit-handoff").textContent).toBe("Revising from feedback");
  expect(screen.getByTestId("or-sidebar-unit-owner").textContent).toBe("Builder");
  const sessions = screen.getAllByTestId("or-sidebar-session");
  expect(sessions.map((row) => row.getAttribute("data-session-id"))).toEqual(["sid-assessor-1", "sid-builder-2"]);
  expect(sessions.map((row) => within(row).getByTestId("or-sidebar-session-state").textContent))
    .toEqual(["succeeded", "Revising from feedback"]);
});

it("scenario (f) gives three cohorts three separate group headings", () => {
  renderSidebar({ units: cohortUnits(["a", "b", "c"]) });
  expect(screen.getAllByTestId("or-sidebar-unit-group").map((group) => within(group).getByTestId("or-sidebar-unit-heading").textContent))
    .toEqual(["cohort · a", "cohort · b", "cohort · c"]);
});

it("keeps headings and one archived total when archived rows are hidden", () => {
  const units = cohortUnits(["a", "b"]).map((unit) => ({ ...unit, attempts: examples.working.attempts }));
  renderSidebar({ units, archived: ["sid-builder-1"] });
  const groups = screen.getAllByTestId("or-sidebar-unit-group");
  expect(groups.map((group) => within(group).getByTestId("or-sidebar-unit-heading").textContent)).toEqual(["cohort · a", "cohort · b"]);
  expect(screen.queryAllByTestId("or-sidebar-session")).toHaveLength(0);
  expect(screen.getAllByText("(2 archived)")).toHaveLength(1);
  fireEvent.click(screen.getByTestId("or-sidebar-archived-toggle"));
  expect(groups.map((group) => within(group).getAllByTestId("or-sidebar-session").length)).toEqual([1, 1]);
});

it("keeps the twin and end controls alongside long worker and group labels", () => {
  const label = "x".repeat(200);
  useStore.getState().applySnapshot([snapshotOf("sid-builder-1")]);
  renderSidebar({ units: [handoffUnit({ collection_key: label, attempts: examples.working.attempts,
    workers: [{ key: "builder", label, kind: "agent" }] })] });
  const heading = screen.getByTestId("or-sidebar-unit-heading");
  expect(heading.textContent).toBe(`cohort · ${label}`);
  expect(heading.classList.contains("break-words")).toBe(true);
  expect(screen.getByText(label, { selector: ".or-run-sidebar__row-title > span" })).toBeTruthy();
  expect(screen.getByTestId("or-sidebar-session-twin")).toBeTruthy();
  expect(screen.getByTestId("or-sidebar-session-end")).toBeTruthy();
});

it.each(["prompting", "idle", "ended", null] as const)("renders session status %s separately from workflow activity", (status) => {
  if (status !== null) useStore.getState().applySnapshot([{ ...snapshotOf("sid-builder-2"), status }]);
  const unit = examples.revising_from_feedback;
  renderSidebar({ units: [{ ...unit, attempts: [unit.attempts[1]] }] });
  const row = within(screen.getByTestId("or-sidebar-session"));
  expect(row.getByTestId("or-sidebar-session-state").textContent).toBe("Revising from feedback");
  expect(row.queryByTestId("or-sidebar-session-status")?.textContent).toBe(
    status === "prompting" ? "running" : status ?? undefined,
  );
});
