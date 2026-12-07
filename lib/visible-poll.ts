/** Subscribe to a read-only feed while its page is visible. The first read is
 * immediate, and returning to an overdue feed refreshes it once. Slow reads
 * never overlap. Each caller handles its own unavailable-data state. */
export function pollWhileVisible(intervalMs: number, read: (signal: AbortSignal) => Promise<void>) {
    const controller = new AbortController();
    let nextRead = 0;
    let running = false;
    let timer: number | undefined;

    async function schedule() {
        window.clearTimeout(timer);
        if (running || document.hidden || controller.signal.aborted) return;
        const wait = nextRead - Date.now();
        if (wait > 0) {
            timer = window.setTimeout(schedule, wait);
            return;
        }
        running = true;
        try {
            await read(controller.signal);
        } finally {
            running = false;
            nextRead = Date.now() + intervalMs;
            void schedule();
        }
    }
    document.addEventListener('visibilitychange', schedule);
    void schedule();
    return () => {
        controller.abort();
        window.clearTimeout(timer);
        document.removeEventListener('visibilitychange', schedule);
    };
}
