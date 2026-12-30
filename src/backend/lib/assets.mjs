// Serves embedded frontend files with their browser content types.
const contentTypes = new Map([
  ['html', 'text/html; charset=utf-8'],
  ['css', 'text/css; charset=utf-8'],
  ['js', 'text/javascript; charset=utf-8'],
  ['mjs', 'text/javascript; charset=utf-8'],
  ['svg', 'image/svg+xml'],
  ['png', 'image/png'],
  ['json', 'application/json; charset=utf-8'],
  ['webmanifest', 'application/manifest+json'],
]);

export function serveAsset(method, path, assets) {
  if (method !== 'GET') return;
  const assetPath = ['/','/study','/decks','/practice','/settings','/insights'].includes(path) ? '/index.html' : path;
  const content = assets.get(assetPath);
  if (content === undefined) return;

  const extension = assetPath.split('.').pop().toLowerCase();
  const bytes = Uint8Array.from(atob(content), character => character.charCodeAt(0));
  return new Response(bytes, {
    headers: {
      'Content-Type': contentTypes.get(extension) ?? 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-cache',
    },
  });
}
