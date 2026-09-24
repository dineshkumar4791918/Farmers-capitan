// A photo as text and back (Deferred: photos in backups and cloud). A backup file is JSON and
// cannot carry a Blob, so a photo travels as a data URL and comes back as the Blob it was.

/** The blob as a data URL: "data:image/jpeg;base64,...". Chunked, so a large photo never blows the call stack. */
export async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  const step = 0x8000
  for (let i = 0; i < bytes.length; i += step) binary += String.fromCharCode(...bytes.subarray(i, i + step))
  return `data:${blob.type || 'application/octet-stream'};base64,${btoa(binary)}`
}

/** The blob a data URL stands for; undefined when the text is not one. */
export function dataUrlToBlob(url: string): Blob | undefined {
  const m = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(url)
  if (!m) return undefined
  const [, type, b64, body] = m
  try {
    if (!b64) return new Blob([decodeURIComponent(body)], { type })
    const binary = atob(body)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return new Blob([bytes], { type })
  } catch {
    return undefined
  }
}
