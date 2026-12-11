import { ComponentType, PropertyDataType, Platform } from "iot-platform/deno"
import { FactoryFn } from '../types.ts';
import { platformDevice, startRandomTimer } from "../utils/device.ts";

const ONE_HOUR = 60 * 60 * 1000;
function generateNextChangeTimeout() {
    return Math.floor(Math.random() * 6 * ONE_HOUR + ONE_HOUR);
}

export const factory: FactoryFn = function (config, device, logger, storage) {
    const plat = new Platform(device.id, config.userName, device.name, config.mqtt.uri, config.mqtt.port, storage);

    const nodeGate = plat.addNode('gate', 'Brána', ComponentType.activator);
    const gateProperty = nodeGate.addProperty({
        propertyId: 'power',
        dataType: PropertyDataType.enum,
        name: 'Brána',
        format: "on",
        settable: true,
    });

    plat.init();

    const stop = startRandomTimer(() => gateProperty.setValue("on"), generateNextChangeTimeout);

    return platformDevice(plat, logger, { cleanUp: stop });
}
