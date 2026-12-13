export type BulkFailure<T> = { item: T; error: string };

export type BulkResult<T> = {
    succeeded: T[];
    failed: BulkFailure<T>[];
};

/**
 * Runs `worker` on every item with a limited concurrency, never throws:
 * failures are collected in the result.
 */
export async function runBulk<T>(
    items: T[],
    worker: (item: T) => Promise<void>,
    onProgress?: (done: number, total: number) => void,
    concurrency = 5
): Promise<BulkResult<T>> {
    const result: BulkResult<T> = { succeeded: [], failed: [] };
    let next = 0;
    let done = 0;

    async function loop() {
        while (next < items.length) {
            const item = items[next++];
            try {
                await worker(item);
                result.succeeded.push(item);
            } catch (e: any) {
                result.failed.push({ item, error: e?.message ?? String(e) });
            }
            onProgress?.(++done, items.length);
        }
    }

    await Promise.all(
        Array.from({ length: Math.min(concurrency, items.length) }, loop)
    );
    return result;
}
