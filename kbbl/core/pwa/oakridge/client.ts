import type { OperatorUnitView } from "./operator-contracts/projections/unit-view";
import { selectMergeDecision, selectMergeReview } from "./adapters/gates";
import { ROOT_DECLARATION } from "./operator-contracts/constants";
import { readUnits, invalidateCachedRunUnits } from "./client-units";
export { invalidateCachedRunUnits } from "./client-units";
import { randomUuid } from "../lib/random-uuid";
import { parseInstallStatus } from "./adapters/install-status";
import type { ExecutedPromptRead } from "./lib/prompt-view";
import type { ExecutedPromptTurn } from "../../executed-prompt";
// API client for the Oakridge backend proxy at /oakridge/api/*.
// All paths are same-origin relative so the PWA needs no CORS config.

import type { CohortPullRequestResponse, ConfirmCohortMergedRequest, ArtifactDetail, ArtifactTypeDescriptor, ReviewInbox } from "./artifact-types";
import type { OakridgeConfig, WorkflowDefSummary } from "./project-types";
import type { RunSummary, RunDetail, ConfirmFinalPullRequestRequest, EpicWorkflowProfile, FinalPullRequestResponse, RepositoryKey, EpicProfileId, WorkflowRunId, RunSessionAttempt, SessionRunLocation } from "./run-types";
import type { CreateRunRequest } from "./launch-types";
import type { OperatorDecideRequest, OperatorIngressResponse } from "./operator-contracts/http/ingress";
import type { OperatorDefinitionDetail, OperatorDefinitionPage, OperatorDefinitionSummary } from "./operator-contracts/projections/definition-view";
import type { OperatorRunInboxBatch } from "./operator-contracts/projections/inbox";
import type { OperatorRunPage, OperatorRunView } from "./operator-contracts/projections/run-view";
import { parseDefinitionPrompts, artifactKeyFromComposite, attemptToWorkOrder, compositeId, latestUnitAttemptPerSession, parseCompositeId, revisionToArtifact, runSnapshot, runSummary, SCALAR_STAGE_UNIT_ID, unwrap as unwrapAdapter, type CompositeId } from "./adapters/core";
import { createCollabClient } from "./client-collab";
import { createGateClient } from "./client-gates";
import { committed, oakridgeGet, oakridgePost, OPERATOR, runPath, unitPath } from "./client-http";
import { classifyRunInbox, replaceInboxRun } from "./adapters/inbox";
import { workflowLaunch } from "./adapters/launch";
import { parseArtifactDetail, parseRunInboxBatch, parseRunView } from "./adapters/parse";

async function resolveArtifactId(id: string): Promise<CompositeId> {
  const parsed = parseCompositeId(id, "artifact");
  if (parsed.ok) return parsed.value;
  const matches: CompositeId[] = [];
  for (const run of await readRunPage()) for (const unit of await readUnits(run.run_id)) {
    for (const artifact of unit.artifacts) if (artifact.latest_revision?.id === id) {
      matches.push({ kind: "artifact", runId: run.run_id, unitId: unit.unit_id, name: `${artifact.artifact_key}:${id}` });
    }
  }
  if (matches.length !== 1) throw new Error(`oakridge ${id}: opaque artifact revision ${matches.length === 0 ? "not found" : "is ambiguous"}`);
  return matches[0];
}

async function readRunPage(isArchived = false): Promise<OperatorRunView[]> {
  const items: OperatorRunView[] = [];
  let cursor: string | null = null;
  do {
    const query = new URLSearchParams({ limit: "100", archived: String(isArchived) });
    if (cursor) query.set("cursor", cursor);
    const path = `${OPERATOR}/runs?${query}`;
    const page: OperatorRunPage = await oakridgeGet(path);
    if (!Array.isArray(page.items) || !(page.next_cursor === null || typeof page.next_cursor === "string"))
      throw new Error(`oakridge ${path}: invalid run page`);
    items.push(...page.items.map((run) => unwrapAdapter(path, parseRunView(run))));
    cursor = page.next_cursor;
  } while (cursor);
  return items;
}

export async function readDefinitions(): Promise<OperatorDefinitionSummary[]> {
  const items: OperatorDefinitionSummary[] = [];
  let cursor: string | null = null;
  do {
    const query = new URLSearchParams({ limit: "100" });
    if (cursor) query.set("cursor", cursor);
    const page = await oakridgeGet<OperatorDefinitionPage>(`${OPERATOR}/definitions?${query}`);
    items.push(...page.items);
    cursor = page.next_cursor;
  } while (cursor);
  return items;
}

async function readRunInboxBatch(runIds: readonly string[]): Promise<OperatorRunInboxBatch["items"]> {
  const entries: OperatorRunInboxBatch["items"][number][] = [];
  for (let offset = 0; offset < runIds.length; offset += 100) {
    const ids = runIds.slice(offset, offset + 100);
    const path = `${OPERATOR}/run-inboxes?ids=${ids.map(encodeURIComponent).join(",")}`;
    const batch = unwrapAdapter(path, parseRunInboxBatch(await oakridgeGet<unknown>(path)));
    entries.push(...batch.items);
  }
  return entries;
}

async function decide(runId: string, unitId: string, review: string, request: OperatorDecideRequest): Promise<string> {
  const path = `${unitPath(runId, unitId)}/reviews/${encodeURIComponent(review)}/decide`;
  return committed(await oakridgePost<OperatorIngressResponse>(path, request), path);
}

export { parseOakridgeRunEventFrame } from "./adapters/event";

export { selectFailureDetail } from "./adapters/boundary";

const gateClient = createGateClient({ readRunPage, readUnits, unitPath, get: oakridgeGet, decide, invalidateCachedRunUnits });
export const { fetchRunGates, fetchRunSentFeedback, fetchGates, resumeGate, fetchMergeStatus } = gateClient;

const collabClient = createCollabClient({ resolveArtifactId, invalidateCachedRunUnits });
export const { fetchThreads, postThread, postMessage, pingThread, resolveThread, postAtomEdit, putArtifactRevisionBody, fetchReviewItems, postReviewItem, patchReviewItem } = collabClient;

export async function fetchOakridgeConfig(): Promise<OakridgeConfig> {
  const res = await fetch("/oakridge/config");
  if (!res.ok) return { available: false };
  return (await res.json()) as OakridgeConfig;
}

export async function fetchRuns(filter?: string): Promise<RunSummary[]> {
  const runs = await readRunPage(filter === "archived");
  return Promise.all(runs.map(async (run) => runSummary(unwrapAdapter(runPath(run.run_id), runSnapshot(run, await readUnits(run.run_id))), run)));
}

function readRunView(path: string): Promise<OperatorRunView> {
  return oakridgeGet<unknown>(path).then((value) => unwrapAdapter(path, parseRunView(value)));
}

export async function fetchRun(id: string): Promise<RunDetail> {
  const path = runPath(id);
  const [run, units] = await Promise.all([readRunView(path), readUnits(id)]);
  return unwrapAdapter(path, runSnapshot(run, units));
}

export function fetchRunSessions(runId: string): Promise<RunSessionAttempt[]> {
  return readUnits(runId).then((units) => unwrapAdapter(runPath(runId), latestUnitAttemptPerSession(units))
    .map(({ unit, attempt }) => unwrapAdapter(unitPath(runId, unit.unit_id), attemptToWorkOrder({ runId, stage: unit.stage ?? ROOT_DECLARATION, unit, attempt }))));
}

export function fetchRunUnits(runId: string): Promise<readonly OperatorUnitView[]> {
  return readUnits(runId);
}

export async function fetchSessionRun(sessionId: string): Promise<SessionRunLocation | null> {
  const runs = await readRunPage();
  for (const run of runs) {
    const units = await readUnits(run.run_id);
    for (const unit of units) {
      const attempt = unit.attempts.find((candidate) => candidate.kbbl_session_id === sessionId);
      if (attempt) return { run_id: run.run_id as WorkflowRunId,
        stage_instance_id: compositeId({ kind: "stage", runId: run.run_id, unitId: unit.unit_id, name: unit.stage ?? ROOT_DECLARATION }),
        stage_key: unit.stage ?? ROOT_DECLARATION, unit_id: unit.collection_key ?? unit.unit_key, work_order_id: attempt.id };
    }
  }
  return null;
}

export async function fetchReviewInbox(): Promise<ReviewInbox> {
  const runs = await readRunPage();
  if (runs.length === 0) return { cohorts: [], items: [] };
  const entries = await readRunInboxBatch(runs.map((run) => run.run_id));
  const runsById = new Map(runs.map((run) => [run.run_id, run]));
  const slices = await Promise.all(entries.map(async (entry) => {
    const path = `${runPath(entry.run_id)}/inbox`;
    const run = runsById.get(entry.run_id);
    if (!run) throw new Error(`oakridge ${path}: run absent from the run page`);
    const [units, workflow_name] = await Promise.all([readUnits(entry.run_id), readDefinitionName(run.definition_id)]);
    return unwrapAdapter(path, classifyRunInbox(entry, units, { workflow_name, run_title: run.title ?? null }));
  }));
  return { cohorts: slices.flatMap((slice) => slice.cohorts), items: slices.flatMap((slice) => slice.items) };
}

export async function refreshReviewInboxRun(runId: string, current: ReviewInbox): Promise<ReviewInbox> {
  const runViewPath = runPath(runId);
  const path = `${runViewPath}/inbox`;
  const [page, units, run] = await Promise.all([
    oakridgeGet<{ readonly items: OperatorRunInboxBatch["items"][number]["items"] }>(path),
    readUnits(runId),
    readRunView(runViewPath),
  ]);
  const runTitle = run.title ?? [...current.items, ...current.cohorts].find((work) => work.run_id === runId)?.run_title ?? null;
  const slice = unwrapAdapter(path, classifyRunInbox({ run_id: runId, items: page.items }, units, {
    workflow_name: await readDefinitionName(run.definition_id), run_title: runTitle,
  }));
  return replaceInboxRun(current, runId, slice);
}

export async function fetchArtifact(id: string): Promise<ArtifactDetail> {
  const parsed = await resolveArtifactId(id);
  const path = `${unitPath(parsed.runId, parsed.unitId)}/artifacts/${encodeURIComponent(artifactKeyFromComposite(parsed.name))}`;
  const [rawArtifact, units] = await Promise.all([oakridgeGet<unknown>(path), readUnits(parsed.runId)]);
  const unit = units.find((candidate) => candidate.unit_id === parsed.unitId);
  if (!unit) throw new Error(`oakridge ${path}: artifact unit not found`);
  const artifact = unwrapAdapter(path, revisionToArtifact(unwrapAdapter(path, parseArtifactDetail(rawArtifact)), unit));
  const run = await readRunView(runPath(parsed.runId));
  const definition = await fetchOperatorDefinition(run.definition_id);
  return { ...artifact, projected_schemas: definition.bundle.schemas,
    proposal_paths: unit.stage ? definition.assessment_embeddings?.[unit.stage]?.[artifactKeyFromComposite(parsed.name)]?.proposals : undefined };
}

export async function confirmCohortMerged(cohortId: string, req: ConfirmCohortMergedRequest): Promise<CohortPullRequestResponse> {
  const separator = cohortId.lastIndexOf(":");
  const stage = unwrapAdapter(cohortId, parseCompositeId(cohortId.slice(0, separator), "stage"));
  const unit = (await readUnits(stage.runId)).find((candidate) => candidate.collection_key === cohortId.slice(separator + 1) || candidate.unit_key === cohortId.slice(separator + 1));
  if (!unit) throw new Error(`oakridge ${cohortId}: unit unavailable`);
  const review = selectMergeReview(unit);
  const decision = selectMergeDecision(unit);
  if (!review || !decision) throw new Error(`oakridge ${cohortId}: merge decision unavailable`);
  await decide(stage.runId, unit.unit_id, review.review, { decision: decision.key, target: decision.target_revision_id, payload: {}, request_id: req.idempotency_key });
  invalidateCachedRunUnits(stage.runId);
  return { cohort_id: cohortId, outcome: { kind: "completed" } };
}

export async function fetchWorkflowDefs(): Promise<WorkflowDefSummary[]> {
  return (await readDefinitions()).map(definitionSummary);
}
const definitionSummary = (definition: OperatorDefinitionSummary): WorkflowDefSummary => ({ id: definition.definition_id, name: definition.bundle.key });
export function fetchWorkflowDef(id: string): Promise<OperatorDefinitionDetail> {
  return fetchOperatorDefinition(id);
}

export function fetchOperatorDefinition(id: string): Promise<OperatorDefinitionDetail> {
  return oakridgeGet<OperatorDefinitionDetail>(`${OPERATOR}/definitions/${encodeURIComponent(id)}`).then(detail => ({ ...detail, prompts: unwrapAdapter("definition", parseDefinitionPrompts(detail.prompts)) }));
}

const definitionNames = new Map<string, Promise<string>>();

function readDefinitionName(definitionId: string): Promise<string> {
  const cached = definitionNames.get(definitionId);
  if (cached) return cached;
  const name = fetchOperatorDefinition(definitionId).then((detail) => detail.bundle.key).catch((error) => {
    definitionNames.delete(definitionId);
    throw error;
  });
  definitionNames.set(definitionId, name);
  return name;
}

export async function createRun(body: CreateRunRequest, idempotencyKey: string): Promise<RunSummary> {
  const definition = await fetchOperatorDefinition(body.workflow_def_id);
  const path = `${OPERATOR}/runs`;
  const launch = unwrapAdapter(path, workflowLaunch(body, definition, idempotencyKey));
  const runId = committed(await oakridgePost<OperatorIngressResponse>(path, launch), path);
  const run = unwrapAdapter(runPath(runId), parseRunView(await oakridgeGet<unknown>(runPath(runId))));
  return runSummary(unwrapAdapter(runPath(runId), runSnapshot(run, await readUnits(runId))), run);
}

export async function cancelRun(runId: string): Promise<unknown> {
  const path = `${runPath(runId)}/cancel`;
  const response = await oakridgePost<OperatorIngressResponse>(path, { request_id: randomUuid() });
  committed(response, path);
  invalidateCachedRunUnits(runId);
  return response;
}

export function archiveRun(runId: string): Promise<unknown> {
  return oakridgePost<unknown>(`${runPath(runId)}/archive`, {});
}

export function unarchiveRun(runId: string): Promise<unknown> {
  return oakridgePost<unknown>(`${runPath(runId)}/unarchive`, {});
}

export function deleteRun(runId: string): Promise<void> {
  return Promise.reject(new Error(`oakridge ${runPath(runId)}: run deletion is not wired; use Cancel or Archive`));
}

export async function retryRunUnit(stageInstanceId: string, unitId: string): Promise<unknown> {
  const stage = unwrapAdapter(stageInstanceId, parseCompositeId(stageInstanceId, "stage"));
  // A collection key repeats across stages (a brief and its cohort share one), so match within the stage.
  const unit = (await readUnits(stage.runId)).find((candidate) => candidate.stage === stage.name
    && (candidate.collection_key ?? SCALAR_STAGE_UNIT_ID) === unitId);
  if (!unit) throw new Error(`oakridge ${stageInstanceId}: unit ${unitId} unavailable`);
  const retry = unit.decisions.find((decision) => decision.submit.kind === "retry");
  if (!retry || retry.submit.kind !== "retry") throw new Error(`oakridge ${stageInstanceId}: retry unavailable`);
  const path = `${unitPath(stage.runId, unit.unit_id)}/workers/${encodeURIComponent(retry.submit.worker)}/retry`;
  const result = await oakridgePost<OperatorIngressResponse>(path, { request_id: randomUuid() });
  invalidateCachedRunUnits(stage.runId);
  return committed(result, path);
}

export function confirmFinalPullRequest(
  runId: string,
  repositoryKey: RepositoryKey,
  request: ConfirmFinalPullRequestRequest,
): Promise<FinalPullRequestResponse> {
  return readUnits(runId).then(async (units) => {
    const unit = units.find((candidate) => candidate.collection_key === repositoryKey && selectMergeReview(candidate));
    const review = unit && selectMergeReview(unit);
    const decision = unit && selectMergeDecision(unit);
    if (!unit || !review || !decision) throw new Error(`oakridge ${runPath(runId)}: merge decision unavailable`);
    await decide(runId, unit.unit_id, review.review, { decision: decision.key, target: decision.target_revision_id, payload: {}, request_id: request.idempotency_key });
    invalidateCachedRunUnits(runId);
    const profile: EpicWorkflowProfile = { id: runId as EpicProfileId, workflow_run_id: runId as WorkflowRunId,
      title: "development", slug: "development", lifecycle_state: "final_integration", final_merge_policy: "external_confirmation",
      base_branch: "", repositories: [], created_at: "", updated_at: "" };
    return { outcome: "waiting", profile };
  });
}

export function fetchArtifactTypes(): Promise<ArtifactTypeDescriptor[]> {
  return Promise.resolve([]);
}

/** The local kbbl read has already redacted all publication credentials. */
export async function readExecutedPrompt(session_id: string): Promise<ExecutedPromptRead> {
  const response = await fetch(`/oakridge/sessions/${encodeURIComponent(session_id)}/executed-prompt`);
  if (response.status === 404) {
    const body = await response.json() as { readonly error?: { readonly code?: string } };
    if (body.error?.code === "not_retained") return { state: "not_retained" };
  }
  if (!response.ok) throw new Error(`Executed prompt read failed (${response.status})`);
  return { state: "retained", turns: await response.json() as ExecutedPromptTurn[] };
}

export async function fetchInstallStatus() {
  const path = `${OPERATOR}/install-status`;
  return unwrapAdapter(path, parseInstallStatus(await oakridgeGet<unknown>(path)));
}
export async function fetchOperatorRun(id: string): Promise<OperatorRunView> {
  const path = runPath(id);
  return unwrapAdapter(path, parseRunView(await oakridgeGet<unknown>(path)));
}

export const fetchPinnedRunDefinition = (id: string) => oakridgeGet<import("./operator-contracts/projections/definition-view").OperatorPinnedDefinition>(`${runPath(id)}/definition`);

/** Usage figures are owned by the DBOS rollup. */
export const readRunUsage = (run_id: string) =>
  oakridgeGet<import("./operator-contracts/domain/usage").OperatorRunUsage>(`${runPath(run_id)}/usage`);
