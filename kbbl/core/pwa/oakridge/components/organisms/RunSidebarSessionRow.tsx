import { paneSelectionClass, paneSelectionName, type PaneSlots } from "../../lib/pane-selection";
import { Button } from "../../../components/atoms/Button";
import { useEffect, useState } from "react";

import type { Sid } from "../../../lib/ids";
import { useEndSession } from "../../../hooks/useEndSession";
import { useStore } from "../../../state/store";
import type { RunWorkspaceSlot } from "../../lib/run-workspace";
import { selectSessionStatusLabel, type SidebarSessionRow } from "../../lib/run-sidebar";
import { selectActivityLabel } from "../../lib/unit-handoff";

interface RunSidebarSessionRowProps {
  row: SidebarSessionRow;
  slots: PaneSlots;
  onOpen: (sessionId: Sid, slot: RunWorkspaceSlot) => void;
}

export function RunSidebarSessionRow({ row, slots, onOpen }: RunSidebarSessionRowProps) {
  const [confirmEnd, setConfirmEnd] = useState(false);
  const status = useStore((state) => state.sessions.get(row.session_id)?.status ?? null);
  const statusLabel = selectSessionStatusLabel(status);
  const activityLabel = row.activity.kind === "in_flight" ? selectActivityLabel(row.activity.activity) : row.activity.status;
  const canEnd = status !== null && !row.is_archived;
  const isTerminal = status === "ended" || status === "fenced" || status === "failed";
  const hideLabel = isTerminal ? "Hide" : "End and hide";
  const { mutation, error } = useEndSession(row.session_id);

  useEffect(() => {
    if (!confirmEnd) return;
    const timer = setTimeout(() => setConfirmEnd(false), 4000);
    return () => clearTimeout(timer);
  }, [confirmEnd]);

  const end = async () => {
    if (mutation.isPending) return;
    try {
      await mutation.mutateAsync();
    } catch {
      // The mutation error is rendered with this row.
    } finally {
      setConfirmEnd(false);
    }
  };

  return (
    <li className="or-run-sidebar__row flex-wrap" data-testid="or-sidebar-session-item">
      <Button variant="sidebar-row"
        type="button"
        className={paneSelectionClass(slots)}
        data-pane-selection={paneSelectionName(slots)}
        onClick={() => onOpen(row.session_id, "primary")}
        data-testid="or-sidebar-session"
        data-session-id={row.session_id}
        data-current={row.is_current}
      >
        <span className="or-run-sidebar__row-title">
          <span className="truncate">{row.worker_label}</span>
          <span className="or-run-sidebar__row-unit shrink-0" data-testid="or-sidebar-session-attempt">{row.attempt_label}</span>
        </span>
        <span className="or-run-sidebar__row-meta">
          <span data-testid="or-sidebar-session-state">{activityLabel}</span>
          {statusLabel !== null && <span data-testid="or-sidebar-session-status">{statusLabel}</span>}
          {row.is_current ? (
            <span className="text-[var(--success-fg)]" data-testid="or-sidebar-session-current">
              current
            </span>
          ) : (
            <span className="text-[var(--text-faint)]" data-testid="or-sidebar-session-superseded">
              superseded
            </span>
          )}
          {row.is_archived && (
            <span className="text-[var(--text-faint)]" data-testid="or-sidebar-session-archived">
              archived
            </span>
          )}
          {row.requires_operator_action && (
            <span
              className="text-[var(--amber-fg)]"
              data-testid="or-sidebar-session-action-required"
            >
              needs you
            </span>
          )}
        </span>
      </Button>
      <Button variant="secondary"
        type="button"
        className="or-run-sidebar__row-twin"
        onClick={() => onOpen(row.session_id, "secondary")}
        aria-label={`Open ${row.stage_key} ${row.unit_label} in the second pane`}
        data-testid="or-sidebar-session-twin"
      >
        ⧉
      </Button>
      {canEnd && (
        <Button variant="secondary"
          type="button"
          className="or-run-sidebar__row-end"
          disabled={mutation.isPending}
          aria-label={confirmEnd ? `Confirm ${hideLabel.toLowerCase()} ${row.stage_key} ${row.unit_label}` : `${hideLabel} ${row.stage_key} ${row.unit_label}`}
          title={isTerminal
            ? "Hide this session while keeping its transcript."
            : "End and hide this session while keeping its transcript."}
          onClick={() => {
            if (!confirmEnd) setConfirmEnd(true);
            else void end();
          }}
          data-testid="or-sidebar-session-end"
        >
          {mutation.isPending ? "…" : confirmEnd ? "✓" : (
            <span className="text-xl leading-none" aria-hidden="true">×</span>
          )}
        </Button>
      )}
      {error && (
        <div className="basis-full px-2 pb-2 text-xs text-[var(--tone-danger-fg)]" role="alert">
          <span>{error}</span>
        </div>
      )}
    </li>
  );
}
