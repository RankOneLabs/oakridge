import type { OperatorArtifactKind } from "../operator-contracts/core-client/core-types";

export type RunArtifactFilter = string;

export const artifactKeyLabel = (typeId: string): string =>
  (typeId.split(".").at(-1) ?? typeId).replaceAll("_", " ");

export function selectArtifactFilters<Row extends { readonly artifact_kind?: OperatorArtifactKind }>(rows: readonly Row[]): readonly { readonly key: string; readonly label: string }[] {
  const kinds = new Set(rows.flatMap(({ artifact_kind }) => artifact_kind ? [artifact_kind] : []));
  return [{ key: "all", label: "All artifacts" }, ...[...kinds].map((key) => ({ key, label: artifactKeyLabel(key) }))];
}

export const selectFilteredRunArtifacts = <Row extends { readonly artifact_kind?: OperatorArtifactKind }>(rows: readonly Row[], filter: RunArtifactFilter): readonly Row[] =>
  filter === "all" ? rows : rows.filter((row) => row.artifact_kind === filter);
