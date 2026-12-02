import { useEffect, useState } from "react";
import { useHideEndedSessions } from "../../hooks/useHideEndedSessions";
import { selectRunHideEndedSessions, type BulkHideOutcome } from "../../lib/session-bulk-hide";
import type { SessionSnapshot } from "../../types";

export interface RunHideEndedControl {
  eligibleCount: number;
  isArmed: boolean;
  isPending: boolean;
  outcome: BulkHideOutcome | undefined;
  onPress: () => void;
}

export function useRunHideEndedControl(runId: string, inventory: Iterable<SessionSnapshot>): RunHideEndedControl {
  const eligibleSessions = selectRunHideEndedSessions([...inventory], runId);
  const bulkHide = useHideEndedSessions();
  const [isArmed, setIsArmed] = useState(false);
  useEffect(() => {
    setIsArmed(false);
  }, [runId]);
  useEffect(() => {
    if (!isArmed) return;
    const timeout = setTimeout(() => setIsArmed(false), 4000);
    return () => clearTimeout(timeout);
  }, [isArmed]);

  const onPress = () => {
    if (bulkHide.isPending || eligibleSessions.length === 0) return;
    if (!isArmed) {
      setIsArmed(true);
      return;
    }
    setIsArmed(false);
    void bulkHide.mutateAsync(eligibleSessions);
  };
  return { eligibleCount: eligibleSessions.length, isArmed, isPending: bulkHide.isPending, outcome: bulkHide.data, onPress };
}
