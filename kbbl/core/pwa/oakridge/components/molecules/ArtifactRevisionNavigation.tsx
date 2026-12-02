import type { ArtifactRevision } from "../../artifact-types";
import { formatRelative } from "../../../lib/time";
import { Button } from "../../../components/atoms/Button";
import { Select } from "../../../components/atoms/Select";
import { selectRevisionLabel, selectRevisionNavigationKind } from "../../lib/review-selection";

interface ArtifactRevisionNavigationProps {
  revisions: readonly ArtifactRevision[];
  selectedIndex: number | null;
  onSelect: (index: number) => void;
}

export function ArtifactRevisionNavigation({
  revisions,
  selectedIndex,
  onSelect,
}: ArtifactRevisionNavigationProps) {
  const count = revisions.length;
  const kind = selectRevisionNavigationKind(count);
  if (kind === "none") return null;

  if (kind === "dropdown") {
    return (
      <span className="or-artifact-detail__rev-nav inline-flex min-w-[8rem] max-w-full">
        <Select
          aria-label="Revision"
          data-testid="or-rev-select"
          value={selectedIndex === null ? "" : String(selectedIndex)}
          onChange={(event) => onSelect(Number(event.target.value))}
        >
          {selectedIndex === null && <option value="" disabled>Select a revision</option>}
          {revisions.map((revision, index) => (
            <option key={revision.id} value={String(index)}>{selectRevisionLabel({ index, count })}</option>
          ))}
        </Select>
      </span>
    );
  }

  return (
    <nav className="or-artifact-detail__rev-nav flex flex-wrap items-center gap-1" aria-label="Revisions" data-testid="or-rev-tabs">
      {revisions.map((revision, index) => (
        <Button
          key={revision.id}
          size="small"
          variant={index === selectedIndex ? "primary" : "secondary"}
          aria-pressed={index === selectedIndex}
          onClick={() => onSelect(index)}
          data-testid={`or-rev-tab-${index}`}
          title={formatRelative(revision.created_at)}
        >
          {selectRevisionLabel({ index, count })}
        </Button>
      ))}
    </nav>
  );
}
