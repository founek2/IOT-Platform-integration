import { z } from "zod";
import { Platform, DeviceStatus, PropertyDataType, ComponentType, Property } from "iot-platform/deno"
import { FactoryFn, optional, withDefault } from '../types.ts';
import mqtt from "mqtt";
import { retry } from '../utils/retry.ts';
import { platformDevice } from '../utils/device.ts';

const FETCH_TIMEOUT = 10_000;

const propertySchema = z.object({
    name: z.string(),
    type: z.enum(PropertyDataType),
    format: optional(z.string()),
    settable: z.boolean(),
})
const sensorSchema = z.object({
    name: optional(z.string()),
    properties: optional(z.record(z.string(), propertySchema))
})

export const Schema = z.object({
    frigateUrl: z.string(),
    frigateMqtt: z.object({
        uri: z.string(),
        port: z.number(),
        prefix: withDefault(z.string(), "frigate"),
        username: optional(z.string()),
        password: optional(z.string())
    }),
    frigateStreamUrl: optional(z.string()),
    sensors: optional(z.record(z.string(), sensorSchema))
})

type FrigateConfig = z.infer<typeof Schema>;

export const factory: FactoryFn<FrigateConfig> = async function (config, bridge, logger, storage, signal) {
    const cams: Record<string, Property> = {};

    const HOST = bridge.frigateUrl;

    async function fetchConfig(): Promise<FrigateRemoteConfig> {
        const frigateConfigRes = await fetch(`${HOST}/api/config`, {
            signal: AbortSignal.any([signal, AbortSignal.timeout(FETCH_TIMEOUT)]),
        });
        if (!frigateConfigRes.ok) {
            throw new Error(`Frigate responded with HTTP ${frigateConfigRes.status}`)
        }
        return frigateConfigRes.json()
    }
    const frigateConfig = await retry(fetchConfig, {
        initialDelay: 5_000,
        maxDelay: 5 * 60_000,
        signal,
        onError: (err, attempt, nextDelay) => {
            const reason = err instanceof Error ? err.message : String(err);
            logger.error(`Failed to fetch config from ${HOST} (attempt ${attempt}): ${reason}. Retrying in ${nextDelay / 1000} s`)
        },
    })

    const cameras = frigateConfig.cameras;

    const plat = new Platform(bridge.id, config.userName, bridge.name, config.mqtt.uri, config.mqtt.port, storage);
    for (const [name, _camera] of Object.entries(cameras)) {
        const node = plat.addNode(name, name, ComponentType.generic);

        const streamName = Object.keys(frigateConfig.go2rtc?.streams || {}).sort().find(streamName => streamName.includes(name))
        if (bridge.frigateStreamUrl && streamName) {
            const stream = node.addProperty({
                propertyId: 'stream',
                dataType: PropertyDataType.string,
                name: "Náhled",
                format: bridge.frigateStreamUrl.includes("webrtc") ? "webrtc" : "video/mp4",
                retained: true,
            });
            const streams = frigateConfig.go2rtc?.streams?.[streamName];
            const multipleStreams = streams && streams.length > 1;
            stream.setValue(`${bridge.frigateStreamUrl}?src=${streamName}&media=video+audio${multipleStreams ? '+microphone' : ''}`)
        }

        const property = node.addProperty({
            propertyId: 'image',
            dataType: PropertyDataType.binary,
            name: "Událost",
            format: "image/jpeg",
        });
        cams[name] = property

        const sensors = bridge.sensors?.[name];
        if (sensors) {
            for (const propertyId in sensors.properties) {
                const property = sensors.properties[propertyId]
                node.addProperty({
                    propertyId: propertyId,
                    dataType: property.type,
                    name: property.name,
                    format: property.format,
                    settable: property.settable
                })
            }
        }
    }

    plat.init()

    const client = mqtt.connect(bridge.frigateMqtt.uri, {
        port: bridge.frigateMqtt.port,
        username: bridge.frigateMqtt.username,
        password: bridge.frigateMqtt.password,
    });

    client.on("connect", function () {
        client.subscribe(`${bridge.frigateMqtt.prefix}/#`);
    });
    client.on("reconnect", () => logger.silly("reconnecting..."))

    client.on("error", function (err) {
        logger.error("error", err);
    });

    client.on("disconnect", function () {
        logger.debug("disconnected");
    });

    const prefix = `${bridge.frigateMqtt.prefix}/`;
    const snapshotSuffix = "/snapshot";
    // When `objects.track` is not set, accept any object Frigate publishes a snapshot for
    const trackedObjects = frigateConfig.objects?.track ? new Set(frigateConfig.objects.track) : undefined;

    client.on("message", function (topic, message) {
        if (topic === `${prefix}available`) {
            plat.publishStatus(message.toString() === "online" ? DeviceStatus.ready : DeviceStatus.disconnected)
            return;
        }

        // {prefix}/{camera}/{object}/snapshot
        if (!topic.startsWith(prefix) || !topic.endsWith(snapshotSuffix)) return;
        const parts = topic.slice(prefix.length, -snapshotSuffix.length).split("/");
        if (parts.length !== 2) return;

        const [camName, objectName] = parts;
        if (trackedObjects && !trackedObjects.has(objectName)) return;
        if (!Object.hasOwn(cams, camName)) return;
        cams[camName].setValue(message)
    })

    return platformDevice(plat, logger, { cleanUp: () => client.endAsync() })
}

interface FrigateRemoteCamera {
    ffmpeg: {
        inputs: { path: string, roles: ("detect" | "record")[] }[]
    },
    motion?: {
        mask: string[]
    },
    zones?: Record<string, { coordinates: string }>
}
interface FrigateRemoteConfig {
    cameras: Record<string, FrigateRemoteCamera>
    objects?: {
        track?: string[]
    }
    go2rtc?: {
        streams?: { [name: string]: string[] }
    }
}