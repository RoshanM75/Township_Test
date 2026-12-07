'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { PlanningCommand, PlanningSnapshot } from './planning-dispatch';
import { sitePath } from './site';
import { createPlannerClient } from './planner-client';

export function createPlanner(snapshot: PlanningSnapshot) {
    return createPlannerClient(snapshot, sitePath('/planning-worker/planning-entry.js'));
}

/** Results belong to a particular snapshot and command. A late result for an old
 * start, profile or release must never appear under the current directions. */
export function usePlannerResult<T>(snapshot: PlanningSnapshot | null, command: PlanningCommand | null, enabled = true) {
    const client = useRef<ReturnType<typeof createPlanner> | null>(null);
    const [state, setState] = useState<{ snapshot: PlanningSnapshot; key: string; result: T | null; error: string } | null>(null);
    // Callers build plain command objects during render. Compare their contents
    // so typing into an unrelated field does not restart an identical search.
    const key = JSON.stringify(command);
    const stableCommand = useMemo(() => JSON.parse(key) as PlanningCommand | null, [key]);
    useEffect(() => {
        if (!snapshot) return;
        const planner = createPlanner(snapshot);
        client.current = planner;
        return () => {
            planner.close();
            client.current = null;
        };
    }, [snapshot]);

    useEffect(() => {
        if (!enabled || !snapshot || !stableCommand || !client.current) return;
        let cancelled = false;
        client.current.run<T>(stableCommand).then(result => {
            if (!cancelled) setState({ snapshot, key, result, error: '' });
        }).catch(() => {
            if (!cancelled) setState({ snapshot, key, result: null, error: 'The walking search could not complete. Refresh the data and try again.' });
        });
        return () => { cancelled = true; };
    }, [snapshot, stableCommand, key, enabled]);

    const current = state?.snapshot === snapshot && state?.key === key;
    return {
        result: current ? state.result : null,
        error: current ? state.error : '',
        pending: !!enabled && !!snapshot && !!command && !current,
        run<R>(request: PlanningCommand) {
            if (!client.current) return Promise.reject<R>(new Error('Walking data is not ready.'));
            return client.current.run<R>(request);
        },
    };
}
