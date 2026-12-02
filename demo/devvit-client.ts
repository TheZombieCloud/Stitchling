/*
 * Demo-only stand-in for '@devvit/web/client' (aliased in demo/vite.config.ts), so the real
 * client runs outside Reddit: expanded mode opens the entry's page, toasts are drawn by the
 * page, links to Reddit just say where they'd go, and realtime is quiet.
 */
const toast = (text: string) => {
  const el = document.createElement('div');
  el.className = 'demo-toast';
  el.textContent = text;
  document.body.append(el);
  setTimeout(() => el.remove(), 2600);
};

export const showToast = (t: string | { text: string }) => toast(typeof t === 'string' ? t : t.text);

export const navigateTo = (url: string) => toast(`On Reddit this opens ${url.replace(/^https:\/\/www\.reddit\.com/, '')}`);

export const requestExpandedMode = (_event: MouseEvent, entry: string) => {
  // Keep the demo settings (query or hash) but don't reset what the viewer just did.
  const params = new URLSearchParams(location.search || location.hash.slice(1));
  params.delete('reset');
  location.href = `${entry}.html#${params.toString()}`;
};

export const exitExpandedMode = () => history.back();

export const getWebViewMode = () => (location.pathname.endsWith('splash.html') ? 'inline' : 'expanded');

export const connectRealtime = (_opts: unknown) => ({ disconnect: async () => undefined });

export const disconnectRealtime = async (_channel: string) => undefined;
