import { FactoryFn, optional, withDefault } from '../types.ts';
import { z } from "zod";
import { Logger } from 'iot-platform/deno';
import { UnifiClient } from './unifi/unifiClient.ts';


const SchemaWebhook = z.object({
    url: z.string(),
    method: optional(z.string()),
    headers: withDefault(z.custom<object>((value) => typeof value === "object" && value !== null), {}),
})
type WebhookConfig = z.infer<typeof SchemaWebhook>;

const SchemaAction = z.object({
    webhooksUp: z.array(SchemaWebhook),
    webhooksDown: z.array(SchemaWebhook),
    hosts: z.array(z.string()),
    lastSeen: withDefault(z.string(), "2d")
})

export const Schema = z.object({
    unifiControllerUrl: z.string(),
    unifiUserName: z.string(),
    unifiPassword: z.string(),
    unifiWatcher: z.array(SchemaAction),
})

type WatcherConfig = z.infer<typeof Schema>;

const MINUTES_30 = 30 * 60 * 1000;
/** Webhooks are re-sent when the cached state is older than this, even without a change */
const CACHE_TTL = 3 * 60 * 60 * 1000;
const WEBHOOK_TIMEOUT = 15_000;
const cache: Record<string, { timestamp: Date, value: boolean } | undefined> = {}

export const factory: FactoryFn<WatcherConfig> = function (_config, device, logger) {

    const client = new UnifiClient(device.unifiControllerUrl, device.unifiUserName, device.unifiPassword)

    async function runSync() {
        try {
            await client.login()

            const activeDevices = await client.listActiveDevices()

            for (const { hosts, webhooksUp, webhooksDown } of device.unifiWatcher) {

                const isOnline = activeDevices.some(d => hosts.includes(d.ip))
                const cacheKey = hosts.join();
                const cached = cache[cacheKey];
                const outdated = cached !== undefined && Date.now() - cached.timestamp.getTime() > CACHE_TTL

                if (cached?.value !== isOnline || outdated) {
                    cache[cacheKey] = { value: isOnline, timestamp: new Date() }

                    await callAllWebhooks(isOnline ? webhooksUp : webhooksDown, logger)
                }
            }
        } catch (err) {
            logger.error(err)
        }
    }

    runSync()
    const interval = setInterval(runSync, MINUTES_30)

    return {
        cleanUp: function () {
            clearInterval(interval)
        },
        healthCheck: function () {
            return {
                deviceId: device.id,
                connected: true
            }
        }
    }
}

/** Calls every webhook; a failing one is logged and does not prevent the others. */
async function callAllWebhooks(webhooks: WebhookConfig[], logger: Logger) {
    for (const { url, method, headers } of webhooks) {
        try {
            const result = await fetch(url, {
                method: method || "POST",
                headers: {
                    ...headers
                },
                signal: AbortSignal.timeout(WEBHOOK_TIMEOUT),
            })
            await result.body?.cancel()

            if (!result.ok)
                logger.error(`Webhook ${url} failed with status`, result.status)
            else logger.debug(`Webhook ${url} sent`, result.status)
        } catch (err) {
            logger.error(`Webhook ${url} failed`, err instanceof Error ? err.message : err)
        }
    }
}