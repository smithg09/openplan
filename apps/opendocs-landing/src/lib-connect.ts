// The connector URL is https://<proxy>/mcp/<workspace-key>. The key is a random
// secret made here, in the browser: the server never issues it and only keeps its
// hash, so there is nothing to sign up for. It is remembered on this device only.
export const PROXY = 'https://opendocs-proxy.onrender.com';
const KEY = 'opendocs:connector-key';

function randomKey(): string {
  const b = crypto.getRandomValues(new Uint8Array(24)); // 192 bits
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function connectorKey(regenerate = false): string {
  try {
    const have = localStorage.getItem(KEY);
    if (have && !regenerate) return have;
    const k = randomKey();
    localStorage.setItem(KEY, k);
    return k;
  } catch { return randomKey(); }
}

export const connectorUrl = (key: string) => `${PROXY}/mcp/${key}`;
