import { cp, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const path = (name) => fileURLToPath(new URL('../' + name, import.meta.url));
await mkdir(path('dist/site'), { recursive: true });
await cp(path('web'), path('dist/site'), { recursive: true });
await mkdir(path('dist/extension'), { recursive: true });
await cp(path('web'), path('dist/extension/app'), { recursive: true });
await cp(path('extension'), path('dist/extension'), { recursive: true });
console.log('Built dist/site and dist/extension.');
