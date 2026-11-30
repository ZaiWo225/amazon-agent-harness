import { readFileSync } from 'node:fs';
import { createListingStore, listingHandler } from './listing-store.mjs';
import { registerMigratedCatalog } from './migrated-catalog.mjs';

export const DATA_PATH = '/commerce/data';
// Public static demo only: never interpolate database, session or credential data here.
// Saved HTML is fetched separately through the host's owner-authenticated API.
export async function commerceResponse() {
  const source = readFileSync(new URL('../web/data.html', import.meta.url), 'utf8');
  const actions = readFileSync(new URL('../web/listing-actions.js', import.meta.url), 'utf8');
  return new Response(source.replace('</script></body>', `${actions}\n</script></body>`), {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; frame-src about:; frame-ancestors 'self'; base-uri 'none'; form-action 'none'",
    },
  });
}

export async function registerCommerceUI(ctx, rehearsalPool) {
  await registerMigratedCatalog(ctx, rehearsalPool);
  ctx.effect(() => ctx.webServer.register({
    path: DATA_PATH, kind: 'exact', resource: commerceResponse,
  }));
  const store = createListingStore(new URL('../data/listings/', import.meta.url));
  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/commerce/listing', methods: ['POST'], requestBody: 'buffered',
    fetch: listingHandler(store),
  }));
}
