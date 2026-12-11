export interface RetryOptions {
    /** Delay before the second attempt, in ms. */
    initialDelay?: number;
    /** Upper bound for the delay between attempts, in ms. */
    maxDelay?: number;
    /** Multiplier applied to the delay after each failed attempt. */
    factor?: number;
    /** Stops retrying (and rejects with the abort reason) once aborted. */
    signal?: AbortSignal;
    onError?: (error: unknown, attempt: number, nextDelay: number) => void;
}

/**
 * Calls `fn` until it resolves. The first attempt runs immediately, later attempts
 * use exponential backoff. Attempts never overlap.
 */
export async function retry<T>(fn: () => Promise<T>, options: RetryOptions = {}): Promise<T> {
    const { initialDelay = 5_000, maxDelay = 60_000, factor = 2, signal, onError } = options;
    let delay = initialDelay;

    for (let attempt = 1; ; attempt++) {
        signal?.throwIfAborted();
        try {
            return await fn();
        } catch (error) {
            signal?.throwIfAborted();
            onError?.(error, attempt, delay);
        }
        await sleep(delay, signal);
        delay = Math.min(delay * factor, maxDelay);
    }
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(signal.reason);

        const onAbort = () => {
            clearTimeout(timer);
            reject(signal!.reason);
        };
        const timer = setTimeout(() => {
            signal?.removeEventListener("abort", onAbort);
            resolve();
        }, ms);
        signal?.addEventListener("abort", onAbort, { once: true });
    });
}
