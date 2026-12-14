import { getStore } from '@netlify/blobs';
import { handle } from '../../../shared/score.mjs';
import { blobRepository } from '../../../shared/store.mjs';

export const config = { path: '/api/daily' };

export default async function daily(request, context) {
  const deployment = context?.deploy?.context || process.env.CONTEXT || 'local';
  // Only production results carry over between the site's published versions.
  const scope = deployment === 'production'
    ? 'live'
    : 'preview-' + (context?.deploy?.id || deployment);
  const openStore = () => getStore({ name: 'gdillion-daily-v1', consistency: 'strong' });
  // Probe storage without adding a run or returning any player's data.
  if (request.method === 'GET' && new URL(request.url).searchParams.get('health') === '1') {
    const headers = { 'Cache-Control': 'no-store' };
    try {
      const day = new Date(Date.now()).toISOString().slice(0, 10);
      await openStore().getMetadata(scope + '/' + day);
      return Response.json({ standings: 'ready' }, { headers });
    } catch {
      return Response.json({ standings: 'unavailable' }, { status: 503, headers });
    }
  }
  return handle(request, (day, player, points) => {
    return blobRepository(openStore(), scope)(day, player, points);
  });
}
