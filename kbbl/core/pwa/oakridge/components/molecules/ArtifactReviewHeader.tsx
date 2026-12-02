import type { ReactNode } from "react";
import { Chip } from "../../../components/atoms/Chip";
import { formatRelative } from "../../../lib/time";
import type { ArtifactDetail, ArtifactRevision } from "../../artifact-types";
import { artifactKeyLabel } from "../../lib/artifact-filter";
import { selectStatusTone } from "../../lib/status-tone";

interface ArtifactReviewHeaderProps {
  readonly artifact: ArtifactDetail;
  readonly revision: ArtifactRevision | null;
  readonly is_latest: boolean;
  readonly navigation: ReactNode;
}

export function ArtifactReviewHeader({ artifact, revision, is_latest, navigation }: ArtifactReviewHeaderProps) {
  return (
    <header className="or-artifact-detail__header" data-testid="or-artifact-header">
      <div className="or-artifact-detail__header-row flex flex-wrap items-center gap-x-3 gap-y-2" data-testid="or-artifact-header-row">
        <h2 className="or-artifact-detail__title min-w-0 break-words" data-testid="or-artifact-type">
          {artifactKeyLabel(artifact.type_id)}
        </h2>
        {navigation}
        {revision && (
          <span className="ml-auto flex flex-wrap items-center gap-2">
            <Chip tone={selectStatusTone(revision.status)} testId="or-revision-status">{revision.status}</Chip>
            {!is_latest && <Chip tone="info" testId="or-revision-historical">Historical revision</Chip>}
            <span className="text-sm text-[var(--text-muted)]" data-testid="or-revision-created">
              {formatRelative(revision.created_at)}
            </span>
          </span>
        )}
      </div>
      <details className="or-artifact-detail__details" data-testid="or-artifact-details">
        <summary>Details</summary>
        <dl className="or-artifact-detail__meta">
          <dt className="or-label">Type</dt>
          <dd><code className="or-code" data-testid="or-artifact-type-id">{artifact.type_id}</code></dd>
          <dt className="or-label">Stage</dt>
          <dd><span data-testid="or-artifact-stage">{artifact.producing_stage}</span></dd>
          {artifact.label && (
            <>
              <dt className="or-label">Unit</dt>
              <dd><code className="or-code" data-testid="or-artifact-unit-label">{artifact.label}</code></dd>
            </>
          )}
          <dt className="or-label">Run</dt>
          <dd><code className="or-code">{artifact.run_id}</code></dd>
          {artifact.component_id && (
            <>
              <dt className="or-label">Component</dt>
              <dd><code className="or-code">{artifact.component_id}</code></dd>
            </>
          )}
          {revision && (
            <>
              <dt className="or-label">Revision</dt>
              <dd><code className="or-code break-all" data-testid="or-revision-id">{revision.id}</code></dd>
            </>
          )}
        </dl>
      </details>
    </header>
  );
}
