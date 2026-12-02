import { useQuery } from "@tanstack/react-query";
import { fetchRunUnits } from "../client";

export function useRunUnits(runId: string, enabled = true) {
  return useQuery({ queryKey: ["oakridge", "run", runId, "units"], queryFn: () => fetchRunUnits(runId), refetchInterval: 10_000, enabled });
}
