const extension = Boolean(globalThis.chrome?.storage?.local);
export async function load(key, fallback) {
  if (extension) return (await chrome.storage.local.get(key))[key] ?? fallback;
  try {
    return JSON.parse(localStorage.getItem('travel-' + key)) ?? fallback;
  } catch {
    return fallback;
  }
}
export async function save(key, value) {
  if (extension) await chrome.storage.local.set({ [key]: value });
  else localStorage.setItem('travel-' + key, JSON.stringify(value));
}
export async function listClips() {
  if (!extension) return load('clips', []);
  const all = await chrome.storage.local.get(null);
  return Object.entries(all).filter(([key]) => key.startsWith('clip:'))
    .map(([, clip]) => clip).sort((a, b) => (a.created || 0) - (b.created || 0));
}
export async function updateClip(clip) {
  if (extension) await save('clip:' + clip.id, clip);
  else {
    const clips = await listClips();
    await save('clips', clips.some((item) => item.id === clip.id) ? clips.map((item) => item.id === clip.id ? clip : item) : [...clips, clip]);
  }
}
export async function removeClip(id) {
  if (extension) await chrome.storage.local.remove('clip:' + id);
  else await save('clips', (await listClips()).filter((item) => item.id !== id));
}
export function exampleReasons(clip) {
  const text = clip.text || '';
  if (/石屋|民宿|露台/u.test(text)) return ['想体验这种住宿', '喜欢这个景观', '想找相似拍照角度'];
  if (/车|公交|交通|路线/u.test(text)) return ['想参考交通方式', '想留意返程', '想少赶路'];
  if (/预约|开放|入口|时间/u.test(text)) return ['想核实开放或预约', '想记住入口', '想避坑'];
  if (clip.type === 'image') return ['喜欢画面里的氛围', '想找同款机位', '想记下这个地方'];
  return ['想体验这里', '喜欢这种旅行节奏', '想保留实用信息'];
}
export async function requestService(endpoint, resource, input) {
  if (!endpoint) throw new Error('尚未配置服务地址');
  const url = new URL(resource, endpoint.endsWith('/') ? endpoint : endpoint + '/');
  const response = await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input), signal: AbortSignal.timeout(25000),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || '服务暂不可用');
  return result;
}
export function allowedService(value) {
  if (!value) return true;
  try {
    const url = new URL(value);
    return !url.username && !url.password && !url.search && !url.hash &&
      (url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)));
  } catch {
    return false;
  }
}
export function imageData(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = async () => {
      try {
        const image = await createImageBitmap(file);
        const scale = Math.min(1, 1200 / Math.max(image.width, image.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
        image.close();
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      } catch {
        reject(new Error('无法读取这张图片'));
      }
    };
    reader.readAsArrayBuffer(file);
  });
}
