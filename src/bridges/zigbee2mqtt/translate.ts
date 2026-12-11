import { Logger } from "iot-platform/deno";
import type { ILocalStorage } from "iot-platform/storage.ts";
import * as deepl from 'deepl-node';
import { calculateHash } from "./hash.ts";

let translator: deepl.Translator
const pendingTranslations = new WeakMap<ILocalStorage, Map<string, Promise<string | undefined>>>();

function getTranslator(apiKey: string) {
    if (!translator) {
        translator = new deepl.Translator(apiKey)
    }
    return translator;
}


export async function translate(text: string, logger: Logger, storage: ILocalStorage, deeplApiKey?: string): Promise<string> {
    if (!deeplApiKey) return text;

    if (text.toLowerCase() === "linkquality") return "Síla signálu";
    if (text.toLowerCase() === "state") return "Stav";

    const source = text.replace(/_/g, " ");
    const key = `zigbee-deepl-en-cs-${await calculateHash(source)}`;
    try {
        const cached = storage.getItem(key);
        if (cached !== null) return cached;
    } catch (error) {
        logger.warning("Failed to read Zigbee translation cache", error);
    }

    let pending = pendingTranslations.get(storage);
    if (!pending) {
        pending = new Map();
        pendingTranslations.set(storage, pending);
    }
    let result = pending.get(key);
    if (!result) {
        result = (async () => {
            let translated: deepl.TextResult;
            try {
                translated = await getTranslator(deeplApiKey).translateText(source, "en", "cs");
            } catch (error) {
                logger.warning(error);
                return undefined;
            }
            try {
                storage.setItem(key, translated.text);
            } catch (error) {
                logger.warning("Failed to write Zigbee translation cache", error);
            }
            return translated.text;
        })();
        pending.set(key, result);
        const translations = pending;
        void result.then(() => translations.delete(key), () => translations.delete(key));
    }

    const translated = await result;
    if (translated === undefined) return text;
    return translated;
}