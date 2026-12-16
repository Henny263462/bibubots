/** Normalize user input like "bibu.example.com/" to "https://bibu.example.com". */
export function normalizeServerUrl(input: string): string {
  let s = input.trim();
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  s = s.replace(/\/+$/, '');
  try {
    const u = new URL(s);
    return `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, '')}`;
  } catch {
    return '';
  }
}

export function wsUrl(server: string, token: string): string {
  const base = server.replace(/^http/i, 'ws');
  return `${base}/api/ws?token=${encodeURIComponent(token)}`;
}

export function hostOf(server: string): string {
  try {
    return new URL(server).host;
  } catch {
    return server;
  }
}
