import { isIP } from 'node:net'
import { networkInterfaces } from 'node:os'
import type { LocalAddress } from './contract.ts'

/** The loopback address a Web profile listens on unless configured otherwise. */
export const LOOPBACK_HOST = '127.0.0.1'

export interface InterfaceEntry {
  address: string
  family: string | number
  internal: boolean
}

/** Whether a value can be passed to DSH's `--host`: one concrete IPv4 address. */
export function isListenHostLiteral(value: unknown): value is string {
  return typeof value === 'string'
    && value !== '0.0.0.0'
    && isIP(value) === 4
}

/**
 * Non-loopback IPv4 addresses currently assigned to this computer. Interface
 * names let the user tell Wi-Fi, Ethernet, and VPN addresses apart. Order is
 * stable so the same addresses produce the same form order.
 */
export function listLocalAddresses(
  interfaces: Record<string, readonly InterfaceEntry[] | undefined> = networkInterfaces(),
): LocalAddress[] {
  const seen = new Set<string>()
  const addresses: LocalAddress[] = []
  for (const [name, entries] of Object.entries(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.internal) continue
      if (entry.family !== 'IPv4' && (entry.family as unknown) !== 4) continue
      if (!isListenHostLiteral(entry.address) || entry.address === LOOPBACK_HOST) continue
      if (seen.has(entry.address)) continue
      seen.add(entry.address)
      addresses.push({ address: entry.address, interface: name })
    }
  }
  return addresses.sort((left, right) => {
    const byInterface = left.interface.localeCompare(right.interface)
    return byInterface !== 0 ? byInterface : left.address.localeCompare(right.address)
  })
}
