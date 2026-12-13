import { type CallbackFn, DeviceStatus, type Platform } from "client-sdk";
import { type Logger } from "../logger.ts";
import type { FactoryReturn, HealthCheck } from "../types.ts";

export function platformHealth(plat: Platform): HealthCheck {
    // `client` is undefined until the device has been paired/connected
    return { deviceId: plat.deviceId, connected: Boolean(plat.client?.connected) };
}

export interface PlatformDeviceOptions {
    /** Runs immediately and then every `interval` ms. A run is skipped while the previous one is still in progress. */
    poll?: { fn: () => unknown; interval: number };
    /** Extra cleanup, run before the platform disconnects. */
    cleanUp?: () => void | Promise<void>;
}

/**
 * Standard FactoryReturn for a module backed by a single Platform: optional polling,
 * cleanup that stops polling and disconnects the platform, and a health check.
 */
export function platformDevice(plat: Platform, logger: Logger, options: PlatformDeviceOptions = {}): FactoryReturn {
    let stopPolling: (() => void) | undefined;
    if (options.poll) stopPolling = startPolling(options.poll.fn, options.poll.interval, logger);

    return {
        cleanUp: async () => {
            stopPolling?.();
            try {
                await options.cleanUp?.();
            } finally {
                await plat.disconnect();
            }
        },
        healthCheck: () => platformHealth(plat),
    };
}

/** Calls `fn` now and then every `interval` ms without overlapping runs. Returns a stop function. */
export function startPolling(fn: () => unknown, interval: number, logger: Logger): () => void {
    let running = false;
    const run = async () => {
        if (running) return;
        running = true;
        try {
            await fn();
        } catch (err) {
            logger.error("Sync failed", err);
        } finally {
            running = false;
        }
    };

    run();
    const timer = setInterval(run, interval);
    return () => clearInterval(timer);
}

/**
 * Wraps a property callback: errors are logged, the device is switched to `alert`
 * and the value is not confirmed.
 */
export function handleAction(plat: Platform, logger: Logger, cb: CallbackFn): CallbackFn {
    return async (newValue, meta) => {
        try {
            return await cb(newValue, meta);
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            if (message.includes("status code: 403")) logger.error("action failed, invalid pre-shared key.");
            else logger.error("action failed. Error:", err);
            plat.publishStatus(DeviceStatus.alert);
            return false;
        }
    };
}

/** Calls `fn` now and then repeatedly after a delay chosen by `nextDelay()`. Returns a stop function. */
export function startRandomTimer(fn: () => void, nextDelay: () => number): () => void {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = () => {
        fn();
        timer = setTimeout(run, nextDelay());
    };
    timer = setTimeout(run, 0);
    return () => clearTimeout(timer);
}
