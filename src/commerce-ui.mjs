import { readFileSync } from 'node:fs';

export const DATA_PATH = '/commerce/data';
// Public static demo only: never interpolate database, session or credential data here.
// A future authenticated business API must use the host's access/ownership checks.
export async function commerceResponse() {
  return new Response(readFileSync(new URL('../web/data.html', import.meta.url)), {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'self'; base-uri 'none'; form-action 'none'",
    },
  });
}

export function registerCommerceUI(ctx) {
  ctx.effect(() => ctx.webServer.register({
    path: DATA_PATH, kind: 'exact', resource: commerceResponse,
  }));
}
