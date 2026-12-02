import { paneSelectionClass, paneSelectionName, type PaneSlots } from "../../lib/pane-selection";
import { Select } from "../../../components/atoms/Select";
import { Button } from "../../../components/atoms/Button";
import type { ArtifactId } from "../../../lib/ids";
import type { RunWorkspaceSlot } from "../../lib/run-workspace";
import { selectReviewStateLabel, type SidebarArtifactsRead } from "../../lib/run-sidebar";
import { selectArtifactFilters, selectFilteredRunArtifacts, artifactKeyLabel, type RunArtifactFilter } from "../../lib/artifact-filter";

interface RunSidebarArtifactsProps {
  artifacts: SidebarArtifactsRead;
  filter: RunArtifactFilter;
  onFilterChange: (filter: RunArtifactFilter) => void;
  /** Artifacts currently on screen in either slot, so the list can mark them. */
  slotsOf: (id: string) => PaneSlots;
  onOpen: (artifactId: ArtifactId, slot: RunWorkspaceSlot) => void;
}

export function RunSidebarArtifacts({ artifacts, filter, onFilterChange, slotsOf, onOpen }: RunSidebarArtifactsProps) {
  const isLoaded = artifacts.kind === "loaded";
  const allRows = isLoaded ? artifacts.rows : [];
  const filters = selectArtifactFilters(allRows);
  const rows = selectFilteredRunArtifacts(allRows, filter);
  return (
    <section className="or-run-sidebar__section" data-testid="or-sidebar-artifacts">
      <h3 className="or-run-sidebar__heading">Artifacts</h3>
      <Select aria-label="Filter artifacts" data-testid="or-sidebar-artifact-filter" value={filter} disabled={!isLoaded}
        onChange={(event) => onFilterChange(filters.find(({ key }) => key === event.target.value)?.key ?? "all")}
        className="px-2! py-1! text-xs!">
        {filters.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
      </Select>
      {artifacts.kind === "pending" && (
        <p className="or-run-sidebar__empty" role="status" data-testid="or-sidebar-artifacts-loading">
          Loading artifacts…
        </p>
      )}
      {artifacts.kind === "unavailable" && (
        <p className="or-run-sidebar__empty text-[var(--amber-fg)]" role="status" data-testid="or-sidebar-artifacts-unavailable">
          Artifact list unavailable
        </p>
      )}
      {isLoaded && allRows.length === 0 && (
        <p className="or-run-sidebar__empty" data-testid="or-sidebar-artifacts-empty">
          No artifacts released yet.
        </p>
      )}
      {allRows.length > 0 && rows.length === 0 && <p className="or-run-sidebar__empty">No artifacts in this group.</p>}
      <ul className="or-run-sidebar__list">
        {rows.map((row) => (
          <li key={row.artifact_id} className="or-run-sidebar__row">
            <Button variant="sidebar-row"
              type="button"
              className={paneSelectionClass(slotsOf(row.artifact_id))}
              data-pane-selection={paneSelectionName(slotsOf(row.artifact_id))}
              onClick={() => onOpen(row.artifact_id, "primary")}
              data-testid="or-sidebar-artifact"
              data-artifact-id={row.artifact_id}
            >
              <span className="or-run-sidebar__row-title">
                {artifactKeyLabel(row.type_id)}
                <span className="or-run-sidebar__row-unit">v{row.revision_number}</span>
              </span>
              <span className="or-run-sidebar__row-meta">
                <span>{row.stage_name}</span>
                <span>{row.label}</span>
                <span data-testid="or-sidebar-artifact-state">{selectReviewStateLabel(row.review_state)}</span>
              </span>
            </Button>
            <Button variant="secondary"
              type="button"
              className="or-run-sidebar__row-twin"
              onClick={() => onOpen(row.artifact_id, "secondary")}
              aria-label={`Open ${artifactKeyLabel(row.type_id)} for ${row.stage_name} ${row.label} v${row.revision_number} in the second pane`}
              data-testid="or-sidebar-artifact-twin"
            >
              ⧉
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
