import { Platform, ComponentType, PropertyDataType } from "iot-platform/deno"
import { FactoryFn, optional, withDefault } from '../types.ts';
import { z } from "zod";
import { runCommand } from "../utils/command.ts";
import { handleAction, platformDevice } from "../utils/device.ts";
import { Samsung } from '../../samsung-tv-control/src/index.ts'
import KEYS from "../../samsung-tv-control/src/keys.ts";
import UPnPClient from '../../node-upnp/index.js'

const ActionSchema = z.object({
    name: z.string(),
    url: z.string()
})

export const Schema = z.object({
    tizenIp: z.string(),
    tizenMac: z.string(),
    tizenToken: optional(z.string()),
    tizenUpnpPort: withDefault(z.number(), 8081),
    tizenActions: optional(z.array(ActionSchema))
})

type TizenConfig = z.infer<typeof Schema>;

// Working keys - KEY_VOLUP, KEY_VOLDOWN
// no Idea how to get current state -> even HA implementation is missing it, as well as app controll - not available in new Tizen version
const SVC_RENDERINGCONTROL = "urn:upnp-org:serviceId:RenderingControl"

export const factory: FactoryFn<TizenConfig> = function (config, device, logger, storage) {
    const configTizen = {
        debug: false, // Default: false
        ip: device.tizenIp,
        mac: device.tizenMac,
        nameApp: device.id, // Default: NodeJS
        port: 8002, // Default: 8002
        token: device.tizenToken,
    }

    const control = new Samsung(configTizen)
    const upnpClient = new UPnPClient({
        url: `http://${device.tizenIp}:9197/dmr`,
        eventsServerPort: device.tizenUpnpPort
    });

    control.on('token', (token: string) => {
        logger.warning(`Token has changed, new value is '${token}' - update it in config file!!!`)
    })

    const plat = new Platform(device.id, config.userName, device.name, config.mqtt.uri, config.mqtt.port, storage);

    function waitForAvailable(timeout: number = 5_000): Promise<boolean> {
        return new Promise((resolve) => {
            const interval = setInterval(async () => {
                if (await control.isAvailablePing()) {
                    clearInterval(interval);
                    resolve(true);
                }
            }, 1000)
            setTimeout(() => {
                clearInterval(interval)
                resolve(false)
            }, timeout);
        })

    }

    const nodeLight = plat.addNode('television', 'Televize', ComponentType.switch);
    const powerProperty = nodeLight.addProperty({
        propertyId: 'power',
        dataType: PropertyDataType.boolean,
        name: 'TV',
        settable: true,
        callback: handleAction(plat, logger, async (newValue) => {
            if (newValue === 'true') {
                await control.turnOn()
                if (await waitForAvailable()) {
                    return true
                } else return false
            } else {
                await control.sendKeyPromise(KEYS.KEY_POWER);
            }
            return true;
        }),
    });

    const volumeProperty = nodeLight.addProperty({
        propertyId: 'volume',
        dataType: PropertyDataType.integer,
        format: '0:80',
        name: 'TV',
        settable: true,
        callback: handleAction(plat, logger, async (newValue) => {
            await upnpClient.call(SVC_RENDERINGCONTROL, "SetVolume", { InstanceID: 0, Channel: "Master", DesiredVolume: parseInt(newValue) })
            return true
        })
    });

    const muteProperty = nodeLight.addProperty({
        propertyId: 'mute',
        dataType: PropertyDataType.boolean,
        name: 'Ztlumit',
        settable: true,
        callback: handleAction(plat, logger, async (newValue) => {
            if (newValue == "true")
                await upnpClient.call(SVC_RENDERINGCONTROL, "SetMute", { InstanceID: 0, Channel: "Master", DesiredMute: true })
            else
                await upnpClient.call(SVC_RENDERINGCONTROL, "SetMute", { InstanceID: 0, Channel: "Master", DesiredMute: false })
            return true
        }),
    });

    if (device.tizenActions) {
        nodeLight.addProperty({
            propertyId: 'view',
            dataType: PropertyDataType.enum,
            format: [...device.tizenActions.map(v => v.name), "stop"].join(","),
            name: 'Zobrazit',
            settable: true,
            callback: handleAction(plat, logger, async (newValue) => {
                const action = device.tizenActions?.find(v => v.name === newValue)
                if (action) {
                    await runCommand("catt", ["--device", device.tizenIp, "cast_site", action.url])
                    return true
                }

                if (newValue === "stop") {
                    await runCommand("catt", ["--device", device.tizenIp, "stop"])
                    return true
                }

                return false;
            }),
        });
    }

    plat.init();

    function updateListener(e: { instanceId: number, name: "Mute" | "Volume", value: number }) {
        switch (e.name) {
            case "Mute":
                if (e.value == 0) muteProperty.setValue("false")
                else muteProperty.setValue("true")
                break;
            case "Volume":
                volumeProperty.setValue(e.value.toString())
                break;
        }
    }

    async function syncStatus() {
        const isOn = await control.isAvailablePing()
        if (isOn) {
            if (powerProperty.getValue() != "true") {
                powerProperty.setValue('true');

                upnpClient.subscribe(SVC_RENDERINGCONTROL, updateListener).catch(() => logger.error('Failed subscribe to updates'))
            }
        }
        else {
            if (powerProperty.getValue() != "false") powerProperty.setValue('false');
        }
    }

    return platformDevice(plat, logger, { poll: { fn: syncStatus, interval: 3 * 60 * 1000 } });
}