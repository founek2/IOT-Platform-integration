import { Platform, ComponentType, PropertyDataType } from "iot-platform/deno"
import { FactoryFn, optional } from '../types.ts';
import { z } from "zod";
import { platformDevice } from "../utils/device.ts";

const ActionSchema = z.object({
    mqttTopic: z.string(),
    mqttValue: z.string(),
    smsNumber: z.string(),
    smsValue: z.string()
})

export const Schema = z.object({
    basicAuth: z.string(),
    endpoint: z.string(),
    fromNumber: z.string(),
    smsActions: optional(z.array(ActionSchema))
})

type SmsConfig = z.infer<typeof Schema>;

export const factory: FactoryFn<SmsConfig> = function (config, device, logger, storage) {
    const plat = new Platform(device.id, config.userName, device.name, config.mqtt.uri, config.mqtt.port, storage);

    const nodeSms = plat.addNode('sms', 'Sms', ComponentType.sensor);
    const smsSendProperty = nodeSms.addProperty({
        propertyId: 'sendSms',
        dataType: PropertyDataType.enum,
        format: "true",
        name: 'SMS odesláno',
    });

    plat.init();

    const actions = device.smsActions ?? [];
    for (const action of actions) {
        logger.debug("Subscribing to", action.mqttTopic)
        plat.subscribeTopic(action.mqttTopic)
    }

    if (actions.length) {
        plat.on("message", (topic, payload) => {
            const value = payload.toString();
            for (const action of actions) {
                if (topic !== action.mqttTopic || value !== action.mqttValue) continue;

                logger.info("sending sms to", action.smsNumber)
                sendMessageViaTwilio(device.endpoint, device.fromNumber, action.smsNumber, action.smsValue, device.basicAuth)
                    .then(res => {
                        if (!res.ok) throw new Error(`Invalid http status ${res.status}`)
                        smsSendProperty.setValue("true")
                    }).catch(e => {
                        logger.error("Failed to send sms", e instanceof Error ? e.message : e)
                    })
            }
        })
    }

    return platformDevice(plat, logger);
}

function sendMessageViaTwilio(endpoint: string, fromNumber: string, toNumber: string, value: string, auth: string) {
    return fetch(endpoint, {
        method: "POST",
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            "Authorization": `Basic ${btoa(auth)}`,
        },
        body: new URLSearchParams({
            'To': toNumber,
            'From': fromNumber,
            'Body': value,
        }),
        signal: AbortSignal.timeout(15_000),
    })
}
