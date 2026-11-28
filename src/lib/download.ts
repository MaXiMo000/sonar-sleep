/** Saves a blob as a file through the browser's download flow. */
export function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export const downloadJson = (filename: string, data: unknown) => downloadBlob(filename, new Blob([JSON.stringify(data)], { type: 'application/json' }))
