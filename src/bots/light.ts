import { ComponentType, PropertyDataType, Platform } from "iot-platform/deno"
import { FactoryFn } from '../types.ts';
import { platformDevice, startRandomTimer } from "../utils/device.ts";

const ONE_HOUR = 60 * 60 * 1000;
function generateNextChangeTimeout() {
    return Math.floor(Math.random() * 2 * ONE_HOUR + ONE_HOUR);
}

export const factory: FactoryFn = function (config, device, logger, storage) {
    const plat = new Platform(device.id, config.userName, device.name, config.mqtt.uri, config.mqtt.port, storage);

    const nodeLight = plat.addNode('light', 'Světlo', ComponentType.switch);
    const powerProperty = nodeLight.addProperty({
        propertyId: 'power',
        dataType: PropertyDataType.boolean,
        name: 'Světlo',
        settable: true,
    });

    plat.init();

    let currentState = false;
    const stop = startRandomTimer(() => {
        currentState = !currentState;
        powerProperty.setValue(currentState.toString())
    }, generateNextChangeTimeout);

    return platformDevice(plat, logger, { cleanUp: stop });
}
