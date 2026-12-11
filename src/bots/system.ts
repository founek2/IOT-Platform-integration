import * as si from 'systeminformation';
import { Platform, ComponentType, PropertyDataType, PropertyClass } from "iot-platform/deno"
import { FactoryFn } from '../types.ts';
import { platformDevice } from "../utils/device.ts";

export const factory: FactoryFn = function (config, device, logger, storage) {
    const plat = new Platform(device.id, config.userName, device.name, config.mqtt.uri, config.mqtt.port, storage);

    const nodeLoad = plat.addNode('load', 'Systém', ComponentType.sensor);

    const loadProperty = nodeLoad.addProperty({
        propertyId: 'load',
        dataType: PropertyDataType.float,
        unitOfMeasurement: '%',
        propertyClass: PropertyClass.Pressure,
        name: 'Zátěž',
    });
    const memoryProperty = nodeLoad.addProperty({
        propertyId: 'memory',
        dataType: PropertyDataType.float,
        unitOfMeasurement: 'GiB',
        name: 'Paměť',
    });
    const cpuProperty = nodeLoad.addProperty({
        propertyId: 'cpu',
        dataType: PropertyDataType.float,
        unitOfMeasurement: 'GHz',
        name: 'CPU',
    });

    plat.init();

    async function sendData() {
        const [cpu, memory, load] = await Promise.all([si.cpu(), si.mem(), si.currentLoad()]);

        memoryProperty.setValue((memory.active * 1e-9).toString().slice(0, 4))
        loadProperty.setValue(load.avgLoad.toString().slice(0, 4))
        cpuProperty.setValue(cpu.speed.toString())
    }

    return platformDevice(plat, logger, { poll: { fn: sendData, interval: 60 * 1000 } });
}
