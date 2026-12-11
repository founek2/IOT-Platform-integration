import { Platform, DeviceStatus, ComponentType, PropertyDataType } from "iot-platform/deno"
import { FactoryFn, optional } from '../types.ts';
import { z } from "zod";
import { runCommand } from "../utils/command.ts";
import { BraviaClient } from "./bravia/BraviaClient.ts"
import { handleAction, platformDevice } from "../utils/device.ts";

const ActionSchema = z.object({
    name: z.string(),
    url: z.string()
})

export const Schema = z.object({
    braviaIp: z.string(),
    braviaPsk: z.number(),
    braviaActions: optional(z.array(ActionSchema))
})

type BraviaConfig = z.infer<typeof Schema>;

export const factory: FactoryFn<BraviaConfig> = function (config, device, logger, storage) {
    const bravia = new BraviaClient(device.braviaIp, device.braviaPsk);
    const plat = new Platform(device.id, config.userName, device.name, config.mqtt.uri, config.mqtt.port, storage);

    const nodeLight = plat.addNode('television', 'Televize', ComponentType.switch);
    const powerProperty = nodeLight.addProperty({
        propertyId: 'power',
        dataType: PropertyDataType.boolean,
        name: 'TV',
        settable: true,
        callback: handleAction(plat, logger, async (newValue) => {
            if (newValue === 'true') await bravia.setPowerStatus(true);
            else await bravia.setPowerStatus(false);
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
            await bravia.setVolume(newValue);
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
                await bravia.muteSpeaker()
            else
                await bravia.unmuteSpeaker()
            return true
        }),
    });

    if (device.braviaActions) {
        nodeLight.addProperty({
            propertyId: 'view',
            dataType: PropertyDataType.enum,
            format: [...device.braviaActions.map(v => v.name), "stop"].join(","),
            name: 'Zobrazit',
            settable: true,
            callback: handleAction(plat, logger, async (newValue) => {
                const action = device.braviaActions?.find(v => v.name === newValue)
                if (action) {
                    await runCommand("catt", ["--device", device.braviaIp, "cast_site", action.url])
                    return true
                }

                if (newValue === "stop") {
                    await runCommand("catt", ["--device", device.braviaIp, "stop"])
                    return true
                }

                return false;
            }),
        });
    }

    plat.init();

    async function syncPlatform() {
        try {
            await bravia.sync();

            powerProperty.setValue(bravia.getPowerStatus() == 'active' ? 'true' : 'false');

            if (bravia.getPowerStatus() === "active") {
                const volume = bravia.getVolume()?.toString()
                if (volume) volumeProperty.setValue(volume);
                muteProperty.setValue(bravia.isMuted().toString())
            }
        } catch (e: any) {
            if (e.code === 'EHOSTUNREACH' || e.code === 'ETIMEDOUT') {
                plat.publishStatus(DeviceStatus.alert);
            } else logger.error(e);
        }
    }

    return platformDevice(plat, logger, { poll: { fn: syncPlatform, interval: 3 * 60 * 1000 } });
}

