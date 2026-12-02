import { useQuery } from "@tanstack/react-query";
import { readAssessmentStatus, type AssessmentAddress } from "../client-assessment";

export const assessmentStatusQueryKey = (address: AssessmentAddress | null) => ["oakridge", "assessment", address] as const;

export function useAssessmentStatus(address: AssessmentAddress | null, enabled: boolean) {
  return useQuery({
    queryKey: assessmentStatusQueryKey(address),
    queryFn: () => {
      if (address === null) throw new Error("Assessment status requires an address");
      return readAssessmentStatus(address);
    },
    enabled: enabled && address !== null,
    refetchInterval: 10_000,
  });
}
