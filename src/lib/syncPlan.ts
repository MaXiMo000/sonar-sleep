import type { LocalNight } from './db.ts'

/**
 * Decides how to merge this device's nights with the signed-in account's.
 *
 * - A night belongs to the account that was signed in when it was recorded,
 *   or else to the first account it syncs to. It never syncs to another one.
 * - Only the server's record of a deletion removes a night from the device.
 *   A night the server is missing is uploaded again, so a server that lost
 *   its data can never empty the device. So is a copy newer than the
 *   server's (the finished night, after another tab synced its checkpoint).
 * - Nights synced by older versions belong to the account whose server list
 *   has them; any other stays on the device only.
 */
export function planSync(local: Pick<LocalNight, 'id' | 'owner' | 'synced' | 'partial'>[], remote: { ids: Set<string>; deleted: Set<string> }, user: string) {
  const plan = { upload: [] as string[], tag: [] as string[], drop: [] as string[], download: [] as string[] }
  for (const n of local) {
    if (n.partial) continue
    const known = remote.ids.has(n.id) || remote.deleted.has(n.id)
    const owner = n.owner ?? (n.synced && !known ? null : user)
    if (owner !== user) continue
    if (remote.deleted.has(n.id)) plan.drop.push(n.id)
    else if (!remote.ids.has(n.id) || !n.synced) plan.upload.push(n.id)
    else if (n.owner !== user) plan.tag.push(n.id)
  }
  const localIds = new Set(local.map((n) => n.id))
  plan.download = [...remote.ids].filter((id) => !localIds.has(id))
  return plan
}
