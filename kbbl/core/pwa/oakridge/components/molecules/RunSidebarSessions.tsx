import { type PaneSlots } from "../../lib/pane-selection";
import { FeedbackMessage } from "../../../components/atoms/FeedbackMessage";
import { selectBulkHideActionLabel, selectBulkHideFailureMessage } from "../../../lib/session-bulk-hide";
import { Button } from "../../../components/atoms/Button";
import { useState, type ReactNode } from "react";

import type { RunHideEndedControl } from "../../hooks/useRunHideEndedControl";
import { selectRunSidebarVisibility, type RunSidebarView, type SidebarSessionRow } from "../../lib/run-sidebar";
import { RunSidebarUnitGroup } from "./RunSidebarUnitGroup";

interface RunSidebarSessionsProps {
  hideEnded: RunHideEndedControl;
  view: RunSidebarView;
  slotsOf: (id: string) => PaneSlots;
  renderRow: (row: SidebarSessionRow, slots: PaneSlots) => ReactNode;
}

export function RunSidebarSessions({ hideEnded, view, slotsOf, renderRow }: RunSidebarSessionsProps) {
  const [showArchived, setShowArchived] = useState(false);
  const visibility = selectRunSidebarVisibility(view, showArchived);
  const hasRows = view.groups.some((group) => group.rows.length > 0);
  const hasVisibleRows = visibility.groups.some((group) => group.rows.length > 0);
  return (
    <section className="or-run-sidebar__section" data-testid="or-sidebar-sessions">
      <h3 className="or-run-sidebar__heading">Sessions</h3>
      <div className="flex flex-wrap items-center gap-2" data-testid="or-sidebar-session-controls">
        <Button variant="secondary" type="button" className="text-xs!"
          onClick={() => setShowArchived((current) => !current)}
          aria-pressed={showArchived} data-testid="or-sidebar-archived-toggle">
          Show all
        </Button>
        {visibility.archived_count > 0 && <span>({visibility.archived_count} archived)</span>}
        <Button variant={hideEnded.isArmed ? "armed" : "secondary"} type="button"
          disabled={hideEnded.eligibleCount === 0 || hideEnded.isPending}
          onClick={hideEnded.onPress} data-testid="or-sidebar-hide-ended">
          {selectBulkHideActionLabel(hideEnded.eligibleCount, hideEnded.isArmed)}
        </Button>
      </div>
      {hideEnded.outcome && <>
        <FeedbackMessage testId="or-sidebar-hide-ended-outcome">
          Archived {hideEnded.outcome.archivedSids.length} of {hideEnded.outcome.eligibleCount}: {hideEnded.outcome.archivedSids.length ? hideEnded.outcome.archivedSids.join(", ") : "none"}.
        </FeedbackMessage>
        {hideEnded.outcome.failures.map((failure) => <FeedbackMessage key={failure.sid} tone="danger">{selectBulkHideFailureMessage(failure)}</FeedbackMessage>)}
      </>}
      {!view.is_action_state_known && (
        <p
          className="or-run-sidebar__empty text-[var(--amber-fg)]"
          role="status"
          data-testid="or-sidebar-sessions-gates-unavailable"
        >
          Gate status unavailable
        </p>
      )}
      {!view.is_session_list_known && (
        <p
          className="or-run-sidebar__empty text-[var(--amber-fg)]"
          role="status"
          data-testid="or-sidebar-sessions-unavailable"
        >
          Session list unavailable
        </p>
      )}
      {view.is_session_list_known && !hasRows && (
        <p className="or-run-sidebar__empty" data-testid="or-sidebar-sessions-empty">
          No sessions yet.
        </p>
      )}
      {view.is_session_list_known && hasRows && !hasVisibleRows && (
        <p className="or-run-sidebar__empty">All sessions are archived.</p>
      )}
      <ul className="or-run-sidebar__list" data-testid="or-sidebar-unit-groups">
        {visibility.groups.map((group) => (
          <RunSidebarUnitGroup key={group.unit_id} group={group} renderRow={renderRow} slotsOf={slotsOf} />
        ))}
      </ul>
    </section>
  );
}
