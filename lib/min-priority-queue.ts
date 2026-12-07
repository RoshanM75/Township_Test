/** Binary min-heap shared by shortest paths, constrained journeys and repair catchments.
 * Equal priorities keep the existing heap tie behaviour so a refactor does not
 * change which of two equally short paths is shown to the walker. */
export class MinPriorityQueue<T> {
    private readonly entries: T[] = [];
    private readonly priority: (entry: T) => number;

    constructor(priority: (entry: T) => number) {
        this.priority = priority;
    }

    push(entry: T) {
        const entries = this.entries;
        const value = this.priority(entry);
        let index = entries.length;
        entries.push(entry);
        while (index > 0) {
            const parent = (index - 1) >> 1;
            if (this.priority(entries[parent]) <= value) break;
            entries[index] = entries[parent];
            index = parent;
        }
        entries[index] = entry;
    }

    pop(): T | undefined {
        const entries = this.entries;
        if (!entries.length) return undefined;
        const first = entries[0];
        const last = entries.pop()!;
        if (entries.length) {
            const value = this.priority(last);
            let index = 0;
            while (2 * index + 1 < entries.length) {
                const left = 2 * index + 1;
                const right = left + 1;
                const child = right < entries.length && this.priority(entries[right]) < this.priority(entries[left]) ? right : left;
                if (this.priority(entries[child]) >= value) break;
                entries[index] = entries[child];
                index = child;
            }
            entries[index] = last;
        }
        return first;
    }
}
