import { useQuery } from "@tanstack/react-query";
import { readAssessmentStatus, type AssessmentAddress } from "../client-assessment";
import { selectAssessmentPresentation, selectAssessmentReadContext, selectAssessmentStatusRead, type AssessmentReadInput } from "../lib/assessment-review";

export const assessmentStatusQueryKey = (address: AssessmentAddress | null) => ["oakridge", "assessment", address] as const;

export function useAssessmentStatus(input: AssessmentReadInput) {
  const { address, enabled, has_open_adjudication } = selectAssessmentReadContext(input);
  const query = useQuery({
    queryKey: assessmentStatusQueryKey(address),
    queryFn: () => {
      if (address === null) throw new Error("Assessment status requires an address");
      return readAssessmentStatus(address);
    },
    enabled,
    refetchInterval: 10_000,
  });
  const read = selectAssessmentStatusRead(enabled, query);
  const presentation = selectAssessmentPresentation({ read, address, revision_id: input.revision_id, has_open_adjudication });
  return { address, enabled, presentation };
}
