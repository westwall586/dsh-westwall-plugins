import type { LocalAddress } from './contract.ts';
/** The loopback address a Web profile listens on unless configured otherwise. */
export declare const LOOPBACK_HOST = "127.0.0.1";
export interface InterfaceEntry {
    address: string;
    family: string | number;
    internal: boolean;
}
/** Whether a value can be passed to DSH's `--host`: one concrete IPv4 address. */
export declare function isListenHostLiteral(value: unknown): value is string;
/**
 * Non-loopback IPv4 addresses currently assigned to this computer. Interface
 * names let the user tell Wi-Fi, Ethernet, and VPN addresses apart. Order is
 * stable so the same addresses produce the same form order.
 */
export declare function listLocalAddresses(interfaces?: Record<string, readonly InterfaceEntry[] | undefined>): LocalAddress[];
