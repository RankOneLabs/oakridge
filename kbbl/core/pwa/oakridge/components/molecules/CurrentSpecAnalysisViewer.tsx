import { useEffect, useState, type MouseEvent } from "react";
import type { ViewerProps } from "../../artifactRegistry";
import { parseCurrentAnalysis } from "../../lib/spec-analysis";
import { selectAnalysisCounts, selectAnalysisSections, selectCodeHotspots, selectOperatorDecisions, selectRequirementsByStatus, type AnalysisSection, type FindingReference } from "../../lib/current-analysis";
import type { CurrentAnalysis, CurrentFinding } from "../../lib/viewer-data";
import { selectCurrentRequirementTone, selectStatusTone } from "../../lib/status-tone";
import { selectFindingSelections } from "../../lib/grading";
import { selectAnalysisItemPaths } from "../../lib/current-item-paths";
import { Chip } from "../../../components/atoms/Chip";
import { artifactLabelClass } from "./ArtifactSection";
import { ArtifactItemGrade } from "./ArtifactItemGrade";
import { ArtifactSectionTabs } from "./ArtifactSectionTabs";
import { CurrentParseFailure, OriginalInput, selectOriginalSpec, SourceReferences } from "./CurrentArtifactParts";

type GradeSlots = Pick<ViewerProps, "source" | "onOpenItem" | "itemGrading">;
type OpenFinding = (event: MouseEvent<HTMLAnchorElement>, reference: FindingReference) => void;

function AnalysisCounts({ analysis }: { analysis: CurrentAnalysis }) {
  const counts = selectAnalysisCounts(analysis);
  return <div className="flex flex-col gap-1.5">
    <div className="flex flex-wrap items-center gap-1.5" data-testid="or-analysis-requirement-counts">
      <span className={artifactLabelClass}>Requirements</span>
      {counts.requirements.map(({ status, count }) => <Chip key={status} tone={selectCurrentRequirementTone(status)}>{count} {status}</Chip>)}
    </div>
    <div className="flex flex-wrap items-center gap-1.5" data-testid="or-analysis-finding-counts">
      <span className={artifactLabelClass}>Findings</span>
      {counts.findings.map(({ severity, count }) => <Chip key={severity} tone={selectStatusTone(severity)}>{count} {severity}</Chip>)}
    </div>
  </div>;
}

function FindingCard({ finding, itemPath, grading }: { finding: CurrentFinding; itemPath: string; grading: GradeSlots }) {
  const resolution = finding.resolution;
  return <section id={`finding-${finding.id}`} className="ml-3 space-y-2 border-l border-[var(--border-muted)] pl-3" data-testid="or-analysis-finding">
    <div className="flex flex-wrap items-center gap-2">
      <code className="or-code">{finding.id}</code>
      <Chip tone={selectStatusTone(finding.severity)}>{finding.severity}</Chip>
      {resolution && <Chip tone="neutral">{resolution.kind}</Chip>}
      <span className="ml-auto"><ArtifactItemGrade source={grading.source} itemPath={itemPath} onOpenItem={grading.onOpenItem} itemGrading={grading.itemGrading} /></span>
    </div>
    <p className="text-sm text-[var(--text-secondary)]">{finding.observation}</p>
    <div className={artifactLabelClass}>Evidence</div>
    <ul>{finding.evidence.map((entry, index) => <li key={index}><Chip tone="muted">{entry.kind}</Chip> <code>{entry.ref}</code> — {entry.detail}</li>)}</ul>
    <div className={artifactLabelClass}>Anticipated change locations</div>
    <ul>{finding.expected_change_locations.map((entry, index) => <li key={index}><code>{entry.path}{entry.symbol ? ` · ${entry.symbol}` : ""}</code></li>)}</ul>
    {resolution && <div className="space-y-1">
      <div className={artifactLabelClass}>Resolution</div>
      <p>{resolution.text}</p>
      {resolution.question && <p>{resolution.question}</p>}
      <ul>{resolution.alternatives?.map((alternative, index) => <li key={index}>{alternative.option}: {alternative.consequence}</li>)}</ul>
      {resolution.kind === "operator_decision" && <ChosenOption chosen={resolution.chosen ?? null} />}
    </div>}
  </section>;
}

function ChosenOption({ chosen }: { chosen: string | null }) {
  return chosen ? <Chip tone="success">Chosen: {chosen}</Chip> : <Chip tone="warning">Undecided</Chip>;
}

function FindingLink({ reference, onOpenFinding, children }: { reference: FindingReference; onOpenFinding: OpenFinding; children: string }) {
  return <a className="mr-2 underline" href={`#finding-${reference.finding.id}`} onClick={(event) => onOpenFinding(event, reference)}>{children}</a>;
}

function RequirementsPanel({ analysis, grading, onOpenOriginalInput }: { analysis: CurrentAnalysis; grading: GradeSlots; onOpenOriginalInput: () => void }) {
  return <div className="space-y-3">
    {selectRequirementsByStatus(analysis).map(({ requirement, index, status }) => <section key={requirement.id} className="space-y-2 rounded border border-[var(--border-muted)] p-3" data-testid="or-analysis-requirement">
      <div className="flex flex-wrap items-center gap-2"><code className="or-code">{requirement.id}</code><Chip tone={selectCurrentRequirementTone(status)}>{status}</Chip></div>
      <p>{requirement.text}</p>
      <SourceReferences refs={requirement.source_refs} onOpenOriginalInput={onOpenOriginalInput} />
      {requirement.findings.map((finding, findingIndex) => <FindingCard key={finding.id} finding={finding} itemPath={`/requirements/${index}/findings/${findingIndex}`} grading={grading} />)}
    </section>)}
  </div>;
}

function HotspotsPanel({ analysis, onShowRequirements }: { analysis: CurrentAnalysis; onShowRequirements: () => void }) {
  const hotspots = selectCodeHotspots(analysis);
  const [scrollTarget, setScrollTarget] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!scrollTarget) return;
    scrollTarget.scrollIntoView?.({ block: "center", behavior: "smooth" });
    setScrollTarget(null);
  }, [scrollTarget]);

  const onOpenFinding: OpenFinding = (event, reference) => {
    event.preventDefault();
    // All panels stay mounted. Resolve the legacy anchor within its requirement
    // and this viewer, then scroll after the Requirements tab becomes visible.
    const viewer = event.currentTarget.closest("article");
    const index = selectRequirementsByStatus(analysis).findIndex(({ requirement }) => requirement.id === reference.requirement_id);
    const requirement = viewer?.querySelectorAll<HTMLElement>('[data-testid="or-analysis-requirement"]')[index];
    setScrollTarget(requirement?.getElementsByTagName("section").namedItem(`finding-${reference.finding.id}`) ?? null);
    onShowRequirements();
  };
  if (hotspots.length === 0) return <p className="text-sm text-[var(--text-muted)]">No code hotspots.</p>;
  return <>
    <p data-testid="or-hotspots-caption" className="text-sm text-[var(--text-muted)]">Score = 5 × blocking + 2 × warning. A triage heuristic for where to look first, not a verdict.</p>
    <ul className="space-y-3">
      {hotspots.map((hotspot) => (
        <li key={hotspot.path} data-testid="or-hotspot" data-path={hotspot.path} className="space-y-1 rounded border border-[var(--border-muted)] p-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <code className="or-code min-w-0 break-all" title={hotspot.path}>{hotspot.path}</code>
            <Chip tone={selectStatusTone("blocking")} testId="or-hotspot-blocking">{hotspot.blocking_count} blocking</Chip>
            <Chip tone={selectStatusTone("warning")} testId="or-hotspot-warning">{hotspot.warning_count} warning</Chip>
            <Chip tone="neutral" testId="or-hotspot-requirements">{hotspot.requirement_count} {hotspot.requirement_count === 1 ? "requirement" : "requirements"}</Chip>
            <span data-testid="or-hotspot-score" className="text-xs text-[var(--text-muted)]">Triage heuristic score {hotspot.score}</span>
          </div>
          {hotspot.requirements.map((group) => (
            <div key={group.requirement_id} data-testid="or-hotspot-requirement" data-requirement-id={group.requirement_id} className="ml-3 flex flex-wrap items-center gap-1.5">
              <code className="or-code">{group.requirement_id}</code>
              {group.references.map((reference) => (
                <span key={`${group.requirement_id}/${reference.finding.id}`} className="inline-flex items-center gap-1">
                  <FindingLink reference={reference} onOpenFinding={onOpenFinding}>{reference.finding.id}</FindingLink>
                  <Chip tone={selectStatusTone(reference.finding.severity)}>{reference.finding.severity}</Chip>
                </span>
              ))}
            </div>
          ))}
        </li>
      ))}
    </ul>
  </>;
}

function DecisionsPanel({ analysis, onOpenFinding }: { analysis: CurrentAnalysis; onOpenFinding: OpenFinding }) {
  const decisions = selectOperatorDecisions(analysis);
  if (decisions.length === 0) return <p className="text-sm text-[var(--text-muted)]">No operator decisions.</p>;
  return <div className="space-y-3">{decisions.map((entry) => <section key={entry.finding.id} className="space-y-1 rounded border border-[var(--border-muted)] p-3">
    <div className="flex flex-wrap items-center gap-2">
      <FindingLink reference={entry} onOpenFinding={onOpenFinding}>{entry.finding.id}</FindingLink>
      <Chip tone={selectStatusTone(entry.finding.severity)}>{entry.finding.severity}</Chip>
      <ChosenOption chosen={entry.finding.resolution?.chosen ?? null} />
    </div>
    <p>{entry.question}</p>
    <ul>{entry.alternatives.map((alternative, index) => <li key={index}>{alternative.option}: {alternative.consequence}</li>)}</ul>
  </section>)}</div>;
}

export function CurrentSpecAnalysisViewer(props: ViewerProps) {
  const parsed = parseCurrentAnalysis(props.body);
  if (!parsed.ok) return <CurrentParseFailure body={props.body} detail={parsed.error.detail} />;
  const analysis = parsed.value;
  return <article className="space-y-4" data-testid="or-current-analysis-viewer">
    <header className="space-y-2">
      <AnalysisCounts analysis={analysis} />
      {props.itemGrading?.renderShowAll(selectFindingSelections(props.source, selectAnalysisItemPaths(analysis)))}
    </header>
    <ArtifactSectionTabs<AnalysisSection> label="Analysis sections" sections={selectAnalysisSections(analysis)} initial="requirements">{(section) => {
      const onOpenFinding: OpenFinding = (event, reference) => { event.preventDefault(); section.openAnchor("requirements", `finding-${reference.finding.id}`); };
      return {
        requirements: <RequirementsPanel analysis={analysis} grading={props} onOpenOriginalInput={() => section.openAnchor("original_input", "original-input")} />,
        hotspots: <HotspotsPanel analysis={analysis} onShowRequirements={() => section.select("requirements")} />,
        decisions: <DecisionsPanel analysis={analysis} onOpenFinding={onOpenFinding} />,
        original_input: <OriginalInput text={selectOriginalSpec(props.source?.producing_attempt_inputs)} />,
      };
    }}</ArtifactSectionTabs>
  </article>;
}
