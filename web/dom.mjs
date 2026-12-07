export function node(tag, properties = {}, children = []) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(properties)) {
    if (value == null) continue;
    if (key.startsWith('aria-') || key.startsWith('data-') || key === 'role') element.setAttribute(key, value);
    else element[key] = value;
  }
  element.append(...children.filter((child) => child != null));
  return element;
}
export function safeUrl(text) {
  try {
    const url = new URL(text);
    if (url.protocol === 'https:' && !url.username && !url.password) return url;
  } catch {}
  return null;
}
export function link(text, url) {
  const allowed = safeUrl(url);
  return allowed ? node('a', { textContent: text, href: allowed.href, target: '_blank', rel: 'noopener noreferrer' }) : null;
}
