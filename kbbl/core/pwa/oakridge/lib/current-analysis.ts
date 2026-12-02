import type { CurrentAnalysis, CurrentFinding, CanonicalRequirement } from "./viewer-data";
import type { SubnavSection } from "./artifact-subnav";
import type { FindingSeverity } from "../artifact-types";
export type CurrentRequirementStatus = "blocked" | "warning" | "implementable" | "not_analyzed";
/** Most urgent first: the order requirements are listed and counted in. */
export const REQUIREMENT_STATUS_ORDER: readonly CurrentRequirementStatus[] = ["blocked", "warning", "implementable", "not_analyzed"];
export function requirementStatus(requirement: CurrentAnalysis["requirements"][number]): CurrentRequirementStatus {
  if (requirement.findings.length === 0) return "not_analyzed";
  if (requirement.findings.some((finding) => finding.severity === "blocking")) return "blocked";
  return requirement.findings.some((finding) => finding.severity === "warning") ? "warning" : "implementable";
}
export interface FindingReference { readonly requirement_id: string; readonly finding: CurrentFinding; readonly path: string }
export const selectAnalysisFindings = (analysis: CurrentAnalysis): FindingReference[] => analysis.requirements.flatMap((requirement, i) =>
  requirement.findings.map((finding, j) => ({ requirement_id: requirement.id, finding, path: `/requirements/${i}/findings/${j}` })));
export function selectAnalysisCounts(analysis: CurrentAnalysis) {
  const findings = selectAnalysisFindings(analysis);
  return {
    requirements: REQUIREMENT_STATUS_ORDER.map((status) => ({ status, count: analysis.requirements.filter((requirement) => requirementStatus(requirement) === status).length })),
    findings: (["blocking", "warning", "info"] as const).map((severity) => ({ severity, count: findings.filter(({ finding }) => finding.severity === severity).length })),
  };
}
export interface OrderedRequirement { readonly requirement: CurrentAnalysis["requirements"][number]; readonly index: number; readonly status: CurrentRequirementStatus }
/** Requirements most urgent first, authored order within a status; `index` stays the requirement's position in the analysis. */
export const selectRequirementsByStatus = (analysis: CurrentAnalysis): readonly OrderedRequirement[] => analysis.requirements
  .map((requirement, index) => ({ requirement, index, status: requirementStatus(requirement) }))
  .sort((left, right) => REQUIREMENT_STATUS_ORDER.indexOf(left.status) - REQUIREMENT_STATUS_ORDER.indexOf(right.status) || left.index - right.index);
export const HOTSPOT_SEVERITY_WEIGHT: Readonly<Record<FindingSeverity, number>> = { blocking: 5, warning: 2, info: 0 };

export interface HotspotRequirementGroup {
  readonly requirement_id: string;
  readonly references: readonly FindingReference[];
}

export interface CodeHotspot {
  readonly path: string;
  readonly score: number;
  readonly blocking_count: number;
  readonly warning_count: number;
  readonly info_count: number;
  readonly finding_count: number;
  readonly requirement_count: number;
  readonly requirements: readonly HotspotRequirementGroup[];
}

export function selectCodeHotspots(analysis: CurrentAnalysis): CodeHotspot[] {
  const findingsByPath = new Map<string, Map<string, FindingReference>>();
  for (const reference of selectAnalysisFindings(analysis)) {
    const { requirement_id, finding } = reference;
    const key = JSON.stringify([requirement_id, finding.id]);
    const paths = new Set([
      ...finding.expected_change_locations.map((location) => location.path),
      ...finding.evidence.filter((evidence) => evidence.kind === "file").map((evidence) => evidence.ref),
    ]);
    for (const path of paths) {
      const findings = findingsByPath.get(path) ?? new Map<string, FindingReference>();
      if (findings.has(key)) continue;
      findings.set(key, reference);
      findingsByPath.set(path, findings);
    }
  }

  return [...findingsByPath].map(([path, findings]): CodeHotspot => {
    const groups = new Map<string, FindingReference[]>();
    const counts: Record<FindingSeverity, number> = { blocking: 0, warning: 0, info: 0 };
    let score = 0;
    for (const reference of findings.values()) {
      const { requirement_id, finding: { severity } } = reference;
      const references = groups.get(requirement_id) ?? [];
      references.push(reference);
      groups.set(requirement_id, references);
      counts[severity]++;
      score += HOTSPOT_SEVERITY_WEIGHT[severity];
    }
    return {
      path,
      score,
      blocking_count: counts.blocking,
      warning_count: counts.warning,
      info_count: counts.info,
      finding_count: findings.size,
      requirement_count: groups.size,
      requirements: [...groups].map(([requirement_id, references]) => ({ requirement_id, references })),
    };
  }).sort((a, b) => b.score - a.score || b.finding_count - a.finding_count || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}
export const selectOperatorDecisions = (analysis: CurrentAnalysis) => selectAnalysisFindings(analysis)
  .filter(({ finding }) => finding.resolution?.kind === "operator_decision")
  .map((reference) => ({ ...reference, question: reference.finding.resolution?.question ?? null,
    alternatives: reference.finding.resolution?.alternatives ?? [], chosen: reference.finding.resolution?.chosen ?? "undecided" }));
export function selectRequirementFindings(requirement: CanonicalRequirement, analysis: CurrentAnalysis | null) {
  const references = analysis ? selectAnalysisFindings(analysis) : [];
  return requirement.analysis_finding_ids.map((id) => ({ id, reference: references.find(({ finding }) => finding.id === id) ?? null }));
}
export type AnalysisSection = "requirements" | "hotspots" | "decisions" | "original_input";
/** The analysis viewer's subnav, requirements first. */
export const selectAnalysisSections = (analysis: CurrentAnalysis): readonly SubnavSection<AnalysisSection>[] => [
  { value: "requirements", label: "Requirements", count: analysis.requirements.length },
  { value: "hotspots", label: "Code hotspots", count: selectCodeHotspots(analysis).length },
  { value: "decisions", label: "Operator decisions", count: selectOperatorDecisions(analysis).length },
  { value: "original_input", label: "Original input", count: null },
];
