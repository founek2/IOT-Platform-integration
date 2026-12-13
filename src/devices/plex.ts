import { Platform, ComponentType, PropertyDataType } from "client-sdk";
import { Logger } from "../logger.ts";
import { FactoryFn, optional } from '../types.ts';
import { z } from "zod";
import plexPinAuth from "plex-api-pinauth";
import PlexAPI from "plex-api";
// @ts-types="@types/websocket"
import { client as WebSocketClient } from "websocket";
import { platformDevice } from "../utils/device.ts";

type Pin = { code: string, id: string };

export const Schema = z.object({
    plexUri: z.string(),
    plexToken: optional(z.string()),
    plexDeviceName: z.string()
})

type PlexConfig = z.infer<typeof Schema>;

export const factory: FactoryFn<PlexConfig> = function (config, device, logger, storage) {
    const url = new URL(device.plexUri);
    const https = url.protocol === "https:";
    const authenticator = plexPinAuth();
    const plexClient = new PlexAPI({
        hostname: url.hostname,
        port: url.port ? Number(url.port) : (https ? 443 : 80),
        https,
        token: device.plexToken,
        authenticator,
        options: {
            identifier: device.id,
            product: "IoT Domu",
            deviceName: "IoT Domu integration",
        }
    });

    const plat = new Platform(device.id, config.userName, device.name, config.mqtt.uri, config.mqtt.port, storage);

    const nodeLight = plat.addNode('player', 'Přehrávač', ComponentType.switch);
    const powerProperty = nodeLight.addProperty({
        propertyId: 'playing',
        dataType: PropertyDataType.boolean,
        name: 'Přehrávání',
    });

    let client: Promise<WebSocketClient | undefined> | undefined;
    if (!device.plexToken) {
        authenticate(authenticator, logger)
    } else {
        client = subscribe(plexClient, device.plexToken, device.plexDeviceName, url, logger,
            (v: boolean) => powerProperty.setValue(v ? "true" : "false"))
            .catch((err) => {
                logger.error("Failed to subscribe to Plex notifications", err)
                return undefined
            })
    }

    plat.init();

    return platformDevice(plat, logger, {
        cleanUp: async () => (await client)?.abort(),
    });
}

// deno-lint-ignore no-explicit-any
function authenticate(authenticator: any, logger: Logger) {
    const checkPin = (pin: Pin) => {
        authenticator.checkPinForAuth(pin, function callback(err: unknown, status: "authorized" | "waiting" | "invalid") {
            if (err) {
                logger.error(err)
            } else if (status === "waiting") {
                setTimeout(() => checkPin(pin), 1000)
            } else if (status == "authorized") {
                logger.info(`Authorization successful, set token to config: "${authenticator.token}"`)
            } else {
                logger.debug("failed requesting auth token")
            }
        });
    }

    authenticator.getNewPin().then(function (pin: Pin) {
        logger.warning(`Visit https://www.plex.tv/link and pass code "${pin.code}"`);

        logger.debug("Waiting for authentication...")
        checkPin(pin)
    }).catch((err: unknown) => logger.error("Failed to request Plex PIN", err));
}

interface PlexDevice { clientIdentifier: string, name: string }

// deno-lint-ignore no-explicit-any
async function subscribe(plexClient: any, token: string, deviceName: string, url: URL, logger: Logger, onChange: (v: boolean) => void) {
    const { MediaContainer: { Device: devices } }: { MediaContainer: { Device: PlexDevice[] } } = await plexClient.query("/devices");
    const client = new WebSocketClient();

    client.on('connectFailed', (error) => logger.error('Plex WebSocket connect error', error.toString()));

    const cache = {} as { playing?: boolean };
    client.on('connect', function (connection) {
        logger.debug('Plex WebSocket connected');
        connection.on('error', (error) => logger.error("Plex WebSocket error", error.toString()));
        connection.on('close', () => logger.debug('Plex WebSocket closed'));
        connection.on('message', function (message) {
            if (message.type !== 'utf8') return;

            let notification: { clientIdentifier: string, state: string } | undefined;
            try {
                notification = JSON.parse(message.utf8Data).NotificationContainer?.PlaySessionStateNotification?.[0];
            } catch {
                logger.error("Invalid Plex notification");
                return;
            }
            if (!notification) return;

            const device = devices.find((d) => d.clientIdentifier === notification.clientIdentifier)
            const isPlaying = notification.state == "playing";

            if (device?.name == deviceName && cache.playing !== isPlaying) {
                onChange(isPlaying)
                cache.playing = isPlaying;
            }
        });
    });
    client.connect(`wss://${url.hostname}/:/websockets/notifications?X-Plex-Token=${token}&filters=playing`);

    return client;
}
