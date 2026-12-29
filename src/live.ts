import { RealtimeClient } from '@supabase/realtime-js';
import { call, type Site } from './upload';

export type Live = { send: (event: object) => void; close: () => void };

/**
 * A direct line to the site while someone may be watching. Nothing on it is stored,
 * and nothing that comes over it is acted on: `onNews` only means "ask the site now".
 * undefined when the site has none or cannot be reached.
 */
export async function openLive(site: Site, onNews: () => void): Promise<Live | undefined> {
  const { status, json } = await call(site, '/api/realtime');
  if (status !== 200 || !json?.url || !json.key || !json.channel) return undefined;
  const base = String(json.url).replace(/\/+$/, '').replace(/^http/, 'ws');
  const client = new RealtimeClient(base.endsWith('/realtime/v1') ? base : `${base}/realtime/v1`, { params: { apikey: json.key } });
  const channel = client.channel(json.channel, { config: { broadcast: { self: false } } });
  let joined = false;
  channel.on('broadcast', { event: 'commands' }, onNews).subscribe((state) => {
    joined = state === 'SUBSCRIBED';
    // One may have been sent while the line was down.
    if (joined) onNews();
  });
  return {
    // Before it has joined, the client would send each one as a separate web request.
    send: (payload) => {
      if (joined) channel.send({ type: 'broadcast', event: 'live', payload }).catch(() => {});
    },
    close: () => {
      client.removeAllChannels().catch(() => {});
      client.disconnect();
    },
  };
}
