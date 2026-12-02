import { useQuery } from "@tanstack/react-query";
import { readAssessmentFeedbackDispositions, type AssessmentAddress, type AssessmentFeedbackHistory } from "../client-assessment";
import { assessmentStatusQueryKey } from "./useAssessmentStatus";

export const assessmentHistoryQueryKey = (address: AssessmentAddress | null) => [...assessmentStatusQueryKey(address), "history"] as const;

export function useAssessmentHistory(address: AssessmentAddress | null, enabled: boolean) {
  return useQuery({
    queryKey: assessmentHistoryQueryKey(address),
    queryFn: ({ client, queryKey }) => {
      if (address === null) throw new Error("Assessment history requires an address");
      return readAssessmentFeedbackDispositions(address, client.getQueryData<AssessmentFeedbackHistory>(queryKey));
    },
    select: (history) => history.dispositions,
    enabled: enabled && address !== null,
    refetchInterval: 10_000,
  });
}

export function invalidateAssessmentReads(queryClient: import("@tanstack/react-query").QueryClient, address: AssessmentAddress): void {
  void queryClient.invalidateQueries({ queryKey: assessmentStatusQueryKey(address), exact: true });
  void queryClient.invalidateQueries({ queryKey: assessmentHistoryQueryKey(address), exact: true });
}
