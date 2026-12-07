const mimePattern = /^image\/(jpeg|png|webp|gif|avif)$/iu;

export function isXhsMedia(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && /(?:^|\.)xhscdn\.com$/iu.test(url.hostname);
  } catch { return false; }
}

export async function captureImage(input, get = fetch) {
  const originalUrl = isXhsMedia(input.originalUrl) ? input.originalUrl : '';
  const previewUrl = isXhsMedia(input.imageUrl) ? input.imageUrl : '';
  const imageUrl = previewUrl || originalUrl;
  const identity = originalUrl || imageUrl;
  const fields = { type: 'image', originalUrl, imageUrl,
    imageKey: String(input.imageKey || (identity ? new URL(identity).pathname.split('!')[0] : '')).slice(0, 240),
    title: String(input.title || '').slice(0, 220), description: String(input.description || '').slice(0, 500) };
  for (const [url, original] of [[originalUrl, true], [previewUrl, false]]) {
    if (!url) continue;
    try {
      const reply = await get(url, { signal: AbortSignal.timeout(8000), credentials: 'omit', redirect: 'error' });
      const mime = reply.headers.get('Content-Type')?.split(';')[0].toLowerCase();
      if (!reply.ok || !mimePattern.test(mime || '')) continue;
      if (Number(reply.headers.get('Content-Length')) > 8_000_000) continue;
      const reader = reply.body.getReader();
      const chunks = [];
      let size = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > 8_000_000) { await reader.cancel(); break; }
        chunks.push(value);
      }
      if (!size || size > 8_000_000) continue;
      const blob = new Blob(chunks, { type: mime });
      const decoded = await createImageBitmap(blob);
      const width = decoded.width;
      const height = decoded.height;
      decoded.close();
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = '';
      for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
      return { ...fields, imageKind: original ? 'original-file' : 'preview-file', image: 'data:' + mime + ';base64,' + btoa(binary), width, height };
    } catch {}
  }
  return { ...fields, imageKind: originalUrl ? 'original-link' : 'unavailable' };
}
