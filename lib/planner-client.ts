import type { PlanningCommand, PlanningSnapshot } from './planning-dispatch.ts';

interface PendingSearch {
    command: PlanningCommand;
    resolve: (result: unknown) => void;
    reject: (error: Error) => void;
}

/** One client owns one graph snapshot. Hidden controls can keep a client without
 * starting a worker or copying a city graph until the first search. */
export function createPlannerClient(snapshot: PlanningSnapshot, workerURL: string) {
    const pending = new Map<number, PendingSearch>();
    let nextId = 0;
    let worker: Worker | null = null;
    let attempted = false;
    let closed = false;

    async function runLocally(id: number) {
        try {
            const { dispatchPlan } = await import('./planning-dispatch.ts');
            const request = pending.get(id);
            if (request) request.resolve(dispatchPlan(snapshot, request.command));
        } catch (error) {
            pending.get(id)?.reject(error instanceof Error ? error : new Error('Walking search unavailable.'));
        } finally {
            pending.delete(id);
        }
    }

    function stopWorker() {
        if (!worker) return;
        worker.onmessage = worker.onerror = worker.onmessageerror = null;
        worker.terminate();
        worker = null;
    }

    function fallBack() {
        // Planner commands only read their snapshot, so an interrupted request can
        // be retried locally. Closing the client cancels even a pending module load.
        stopWorker();
        for (const id of pending.keys()) void runLocally(id);
    }

    function getWorker() {
        if (attempted) return worker;
        attempted = true;
        if (typeof Worker === 'undefined') return null;
        try {
            worker = new Worker(workerURL, { type: 'module' });
            worker.onmessage = ({ data }) => {
                const request = pending.get(data.id);
                if (!request) return;
                pending.delete(data.id);
                if (data.error) request.reject(new Error(data.error));
                else request.resolve(data.result);
            };
            worker.onerror = worker.onmessageerror = fallBack;
            worker.postMessage({ type: 'initialise', snapshot });
        } catch {
            stopWorker();
        }
        return worker;
    }

    return {
        run<T>(command: PlanningCommand): Promise<T> {
            if (closed) return Promise.reject(new Error('Search replaced.'));
            const activeWorker = getWorker();
            const id = ++nextId;
            return new Promise((resolve, reject) => {
                pending.set(id, { command, resolve: result => resolve(result as T), reject });
                if (!activeWorker) {
                    void runLocally(id);
                    return;
                }
                try {
                    activeWorker.postMessage({ type: 'run', id, command });
                } catch {
                    fallBack();
                }
            });
        },
        close() {
            closed = true;
            stopWorker();
            for (const request of pending.values()) request.reject(new Error('Search replaced.'));
            pending.clear();
        },
    };
}
