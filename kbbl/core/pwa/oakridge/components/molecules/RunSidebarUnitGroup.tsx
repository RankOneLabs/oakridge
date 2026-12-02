import type { ReactNode } from "react";
import { Chip } from "../../../components/atoms/Chip";
import type { PaneSlots } from "../../lib/pane-selection";
import type { SidebarSessionRow, SidebarUnitGroup } from "../../lib/run-sidebar";
import { selectActivityLabel, type HandoffOwner } from "../../lib/unit-handoff";

interface RunSidebarUnitGroupProps {
  group: SidebarUnitGroup;
  renderRow: (row: SidebarSessionRow, slots: PaneSlots) => ReactNode;
  slotsOf: (id: string) => PaneSlots;
}

function HandoffLine({ label, owner }: { label: string; owner: HandoffOwner | null }) {
  return (
    <div className="or-run-sidebar__row-meta items-center">
      <span data-testid="or-sidebar-unit-handoff">{label}</span>
      {owner !== null && (
        <Chip tone={owner.kind === "operator" ? "warning" : "neutral"} testId="or-sidebar-unit-owner">
          <span className="min-w-0 break-words">
            {owner.kind === "worker" ? owner.label : owner.kind === "operator" ? "you" : "external"}
          </span>
        </Chip>
      )}
    </div>
  );
}

export function RunSidebarUnitGroup({ group, renderRow, slotsOf }: RunSidebarUnitGroupProps) {
  const { handoff } = group;
  return (
    <li className="or-run-sidebar__group min-w-0" data-testid="or-sidebar-unit-group" data-unit-id={group.unit_id}>
      <div className="px-2 py-1 text-sm">
        <span data-testid="or-sidebar-unit-heading" className="min-w-0 break-words">{group.heading}</span>
        {handoff.kind === "in_flight"
          ? handoff.activities.map((activity) => (
            <HandoffLine key={activity.attempt_id} label={selectActivityLabel(activity)} owner={activity.owner} />
          ))
          : <HandoffLine label={handoff.label} owner={handoff.owner} />}
      </div>
      <ul className="or-run-sidebar__list">
        {group.rows.map((row) => renderRow(row, slotsOf(row.session_id)))}
      </ul>
    </li>
  );
}
