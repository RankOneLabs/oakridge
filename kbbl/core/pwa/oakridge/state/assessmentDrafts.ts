import { create } from "zustand";
import type { AssessmentAddress } from "../client-assessment";
import { EMPTY_DRAFT, EMPTY_ITEM_DRAFT, type AssessmentDraft, type AssessmentItemDraft } from "../lib/assessment-review";

type AssessmentDraftKey = string & { readonly __brand: "AssessmentDraftKey" };

interface AssessmentDraftsState {
  readonly drafts: ReadonlyMap<AssessmentDraftKey, AssessmentDraft>;
  updateChoice: (key: AssessmentDraftKey, item: string, patch: Partial<AssessmentItemDraft>) => void;
  setFollowUp: (key: AssessmentDraftKey, assignment: string, reason: string) => void;
  setNewInstruction: (key: AssessmentDraftKey, text: string) => void;
}

export function assessmentDraftKey(address: AssessmentAddress, assessment_revision: string): AssessmentDraftKey {
  return JSON.stringify([address.run, address.unit, address.artifact, assessment_revision]) as AssessmentDraftKey;
}

export function selectAssessmentDraft(state: AssessmentDraftsState, key: AssessmentDraftKey): AssessmentDraft {
  return state.drafts.get(key) ?? EMPTY_DRAFT;
}

function selectDraftAddressPrefix(key: AssessmentDraftKey): string {
  // Branded keys are written exclusively by assessmentDraftKey.
  const [run, unit, artifact] = JSON.parse(key) as readonly [string, string, string, string];
  return JSON.stringify([run, unit, artifact]).slice(0, -1) + ",";
}

export const useAssessmentDrafts = create<AssessmentDraftsState>()((set) => {
  function updateDraft(key: AssessmentDraftKey, update: (draft: AssessmentDraft) => AssessmentDraft) {
    set((state) => {
      const prefix = selectDraftAddressPrefix(key);
      const drafts = new Map([...state.drafts].filter(([candidate]) => !candidate.startsWith(prefix)));
      drafts.set(key, update(selectAssessmentDraft(state, key)));
      return { drafts };
    });
  }

  return {
    drafts: new Map(),
    updateChoice: (key, item, patch) => updateDraft(key, (draft) => ({
      ...draft, choices: { ...draft.choices, [item]: { ...(draft.choices[item] ?? EMPTY_ITEM_DRAFT), ...patch } },
    })),
    setFollowUp: (key, assignment, reason) => updateDraft(key, (draft) => ({
      ...draft, follow_ups: { ...draft.follow_ups, [assignment]: reason },
    })),
    setNewInstruction: (key, text) => updateDraft(key, (draft) => ({ ...draft, new_instruction: text })),
  };
});
