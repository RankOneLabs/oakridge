import type { ArtifactId, Sid } from "../../lib/ids";
import type { SessionStatus } from "../../types";
import { artifactId, artifactType, isVisibleArtifact, latestAttemptPerSession } from "../adapters/core";
import type { ArtifactRevisionStatus } from "../artifact-types";
import type { OperatorArtifactKind } from "../operator-contracts/core-client/core-types";
import type { OperatorUnitView } from "../operator-contracts/projections/unit-view";
import type { RunGatesRead } from "./run-overview";
import { selectRevisionStatus } from "./revision-status";
import { selectAttemptActivity, selectUnitHandoff, selectWorkerLabel, type AttemptActivity, type UnitHandoff } from "./unit-handoff";

export type RunUnitsRead =
  | { kind: "loaded"; units: readonly OperatorUnitView[] }
  | { kind: "pending" }
  | { kind: "unavailable" };

interface RunUnitsQueryState {
  units: readonly OperatorUnitView[] | undefined;
  is_pending: boolean;
  is_error: boolean;
}

export function selectRunUnitsRead({ units, is_pending, is_error }: RunUnitsQueryState): RunUnitsRead {
  if (units !== undefined) return { kind: "loaded", units };
  if (is_error) return { kind: "unavailable" };
  if (is_pending) return { kind: "pending" };
  return { kind: "loaded", units: [] };
}

export function selectSessionStatusLabel(status: SessionStatus | null): string | null {
  switch (status) {
    case "prompting": return "running";
    case "idle":
    case "ended":
    case "failed":
    case "fenced":
    case "provisioning":
    case "unknown":
    case null: return status;
  }
}

export interface SidebarSessionRow {
  row_key: string;
  session_id: Sid;
  unit_id: string;
  stage_key: string;
  unit_label: string;
  worker_key: string;
  worker_label: string;
  attempt_label: string;
  activity: { kind: "in_flight"; activity: AttemptActivity } | { kind: "terminal"; status: "succeeded" | "failed" };
  is_current: boolean;
  is_archived: boolean;
  requires_operator_action: boolean;
}

export interface SidebarUnitGroup {
  unit_id: string;
  heading: string;
  handoff: UnitHandoff;
  rows: readonly SidebarSessionRow[];
}

export interface RunSidebarView {
  groups: readonly SidebarUnitGroup[];
  is_action_state_known: boolean;
  is_session_list_known: boolean;
}

interface RunSidebarInput {
  units: RunUnitsRead;
  gates: RunGatesRead;
  purgedSessionIds: ReadonlySet<string>;
  archivedSessionIds: ReadonlySet<string>;
}

type StagedUnit = OperatorUnitView & { stage: string };

const hasStage = (unit: OperatorUnitView): unit is StagedUnit => unit.stage !== null;

function selectStagedUnits(units: readonly OperatorUnitView[]): readonly StagedUnit[] {
  const stages = new Map<string, StagedUnit[]>();
  for (const unit of units) {
    if (!hasStage(unit)) continue;
    const members = stages.get(unit.stage);
    if (members === undefined) stages.set(unit.stage, [unit]);
    else members.push(unit);
  }
  return [...stages.values()].flat();
}

const selectUnitLabel = (unit: OperatorUnitView): string => unit.collection_key ?? unit.unit_key;

function selectSessionRows(
  unit: StagedUnit,
  { gates, purgedSessionIds, archivedSessionIds }: Omit<RunSidebarInput, "units">,
): readonly SidebarSessionRow[] {
  const latest = latestAttemptPerSession(unit.attempts);
  if (!latest.ok) return [];

  const unitLabel = selectUnitLabel(unit);
  const attemptCounts = new Map<string, number>();
  for (const attempt of unit.attempts) {
    attemptCounts.set(attempt.worker, (attemptCounts.get(attempt.worker) ?? 0) + 1);
  }
  return latest.value.flatMap((attempt): SidebarSessionRow[] => {
    const sessionId = attempt.kbbl_session_id;
    if (sessionId === null || purgedSessionIds.has(sessionId)) return [];
    const { status } = attempt;
    const activity: SidebarSessionRow["activity"] = status === "succeeded" || status === "failed"
      ? { kind: "terminal", status }
      : { kind: "in_flight", activity: selectAttemptActivity(unit, attempt) };
    const requiresOperatorAction = gates.kind === "loaded" && gates.gates.some((gate) =>
      gate.actionable && gate.stage_name === unit.stage && gate.unit_id === unitLabel
      && (gate.session_id === undefined ? attempt.is_current : gate.session_id === sessionId),
    );
    return [{
      row_key: JSON.stringify([unit.unit_id, sessionId]),
      session_id: sessionId as Sid,
      unit_id: unit.unit_id,
      stage_key: unit.stage,
      unit_label: unitLabel,
      worker_key: attempt.worker,
      worker_label: selectWorkerLabel(unit, attempt.worker),
      attempt_label: `attempt ${attempt.number} of ${attemptCounts.get(attempt.worker)}`,
      activity,
      is_current: attempt.is_current,
      is_archived: archivedSessionIds.has(sessionId),
      requires_operator_action: requiresOperatorAction,
    }];
  });
}

export function selectRunSidebar({ units, ...options }: RunSidebarInput): RunSidebarView {
  return {
    groups: units.kind === "loaded" ? selectStagedUnits(units.units).map((unit) => ({
      unit_id: unit.unit_id,
      heading: unit.collection_key === null ? unit.stage : `${unit.stage} · ${unit.collection_key}`,
      handoff: selectUnitHandoff(unit),
      rows: selectSessionRows(unit, options),
    })) : [],
    is_action_state_known: options.gates.kind === "loaded",
    is_session_list_known: units.kind === "loaded",
  };
}

interface RunSidebarVisibility {
  archived_count: number;
  groups: readonly SidebarUnitGroup[];
}

export function selectRunSidebarVisibility(view: RunSidebarView, show_archived: boolean): RunSidebarVisibility {
  return {
    archived_count: view.groups.reduce((total, group) => total + group.rows.filter((row) => row.is_archived).length, 0),
    groups: show_archived ? view.groups : view.groups.map((group) => ({
      ...group,
      rows: group.rows.filter((row) => !row.is_archived),
    })),
  };
}

type SidebarReviewState = "in_review" | ArtifactRevisionStatus;

export interface SidebarArtifactRow {
  artifact_id: ArtifactId;
  type_id: string;
  artifact_kind: OperatorArtifactKind;
  stage_name: string;
  label: string;
  revision_number: number;
  review_state: SidebarReviewState;
}

export type SidebarArtifactsRead =
  | { kind: "loaded"; rows: readonly SidebarArtifactRow[] }
  | Exclude<RunUnitsRead, { kind: "loaded" }>;

export function selectSidebarArtifactsRead(units: RunUnitsRead): SidebarArtifactsRead {
  if (units.kind !== "loaded") return units;
  return { kind: "loaded", rows: selectSidebarArtifactRows(units.units) };
}

export function selectSidebarArtifactRows(units: readonly OperatorUnitView[]): readonly SidebarArtifactRow[] {
  return selectStagedUnits(units).flatMap((unit) => unit.artifacts.flatMap((artifact): SidebarArtifactRow[] => {
    const revision = artifact.latest_revision;
    if (revision === null || !isVisibleArtifact(artifact)) return [];
    return [{
      artifact_id: artifactId(artifact) as ArtifactId,
      type_id: artifactType(unit.stage, artifact).id,
      artifact_kind: artifact.kind,
      stage_name: unit.stage,
      label: selectUnitLabel(unit),
      revision_number: revision.number,
      review_state: unit.reviews.some((review) => review.reviewed_revision_id === revision.id)
        ? "in_review" : selectRevisionStatus(revision.id, unit.recorded_decisions),
    }];
  }));
}

export const selectReviewStateLabel = (state: SidebarReviewState): string =>
  state === "in_review" ? "in review" : state;
