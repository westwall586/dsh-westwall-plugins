import { isIP } from 'node:net';
import { networkInterfaces } from 'node:os';
/** The loopback address a Web profile listens on unless configured otherwise. */
export const LOOPBACK_HOST = '127.0.0.1';
/** Whether a value can be passed to DSH's `--host`: one concrete IPv4 address. */
export function isListenHostLiteral(value) {
    return typeof value === 'string'
        && value !== '0.0.0.0'
        && isIP(value) === 4;
}
/**
 * Non-loopback IPv4 addresses currently assigned to this computer. Interface
 * names let the user tell Wi-Fi, Ethernet, and VPN addresses apart. Order is
 * stable so the same addresses produce the same form order.
 */
export function listLocalAddresses(interfaces = networkInterfaces()) {
    const seen = new Set();
    const addresses = [];
    for (const [name, entries] of Object.entries(interfaces)) {
        for (const entry of entries ?? []) {
            if (entry.internal)
                continue;
            if (entry.family !== 'IPv4' && entry.family !== 4)
                continue;
            if (!isListenHostLiteral(entry.address) || entry.address === LOOPBACK_HOST)
                continue;
            if (seen.has(entry.address))
                continue;
            seen.add(entry.address);
            addresses.push({ address: entry.address, interface: name });
        }
    }
    return addresses.sort((left, right) => {
        const byInterface = left.interface.localeCompare(right.interface);
        return byInterface !== 0 ? byInterface : left.address.localeCompare(right.address);
    });
}
//# sourceMappingURL=network.js.map