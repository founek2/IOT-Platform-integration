// Logic from https://github.com/mathieu-mp/intex-spa/tree/main

function mod(number: bigint, mod: bigint) {
    return ((number % mod) + mod) % mod;
}

/** Return integer checksum for the given data, as expected by Intex Spa protocol */
export function checksum_as_int(data: string): bigint {
    let calculated_checksum = 0xFFn

    for (let i = 0; i < data.length; i += 2) {
        calculated_checksum = calculated_checksum - (
            BigInt("0x" + data.slice(i, i + 2))
        )
    }

    calculated_checksum = mod(calculated_checksum, 0xFFn)

    // Fix: https://github.com/mathieu-mp/intex-spa/issues/27
    if (calculated_checksum == 0x00n) {
        calculated_checksum = 0xFFn
    }

    return calculated_checksum
}

/** Return string checksum for the given data, as expected by Intex Spa protocol
 *  Return checksum as a hex string without 0x prefix
*/
export function checksum_as_str(data: string): string {
    return checksum_as_int(data).toString(16).toUpperCase().padStart(2, "0")
}
