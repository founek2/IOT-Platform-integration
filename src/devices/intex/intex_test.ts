import { assertEquals, assertObjectMatch } from "@std/assert";
import { checksum_as_str } from "./checksum.ts";
import { decodeData } from "./spaDecoder.ts";

Deno.test("intex checksum matches known frames", () => {
    assertEquals(checksum_as_str("FFFF110F0107002200000000808080220000"), "12");
    assertEquals(checksum_as_str("FFFF110F0107002500000000808080260000"), "0B");
});

Deno.test("intex decoder parses known status frames", () => {
    assertObjectMatch(decodeData('FFFF110F010700220000000080808022000012'), {
        power: true,
        filter: true,
        heater: true,
        jets: false,
        bubbles: false,
        sanitizer: false,
        currentTemp: 34,
        presetTemp: 34,
        errorCode: undefined,
    });
    assertObjectMatch(decodeData('FFFF110F01070025000000008080802500000C'), {
        bubbles: false,
        jets: false,
        sanitizer: false,
        filter: true,
        heater: true,
        currentTemp: 37,
        presetTemp: 37,
    });
    assertObjectMatch(decodeData('23002400000000808E80250000E2'), {
        bubbles: false,
        jets: false,
        sanitizer: true,
        filter: true,
        currentTemp: 36,
        presetTemp: 37,
    });
});
