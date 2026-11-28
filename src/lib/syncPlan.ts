/**
 * Decides how to merge this device's nights with the server's.
 * A night marked `synced` that the server no longer has was deleted on
 * another device, so it is dropped here rather than uploaded again.
 */
export function planSync(local: { id: string; synced?: boolean; partial?: boolean }[], remoteIds: Set<string>) {
  const localIds = new Set(local.map((n) => n.id))
  return {
    upload: local.filter((n) => !n.partial && !n.synced).map((n) => n.id),
    drop: local.filter((n) => n.synced && !remoteIds.has(n.id)).map((n) => n.id),
    download: [...remoteIds].filter((id) => !localIds.has(id)),
  }
}
