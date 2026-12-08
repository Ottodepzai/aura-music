import type { DiscordPresencePayload } from '@auramix/shared';
import { Hono } from 'hono';
import { discordRpcManager } from '../services/discordRpc.js';

export const discordRoutes = new Hono();

discordRoutes.get('/status', (c) => {
  return c.json(discordRpcManager.getStatus());
});

discordRoutes.post('/presence', async (c) => {
  try {
    const body = (await c.req.json()) as DiscordPresencePayload;
    const status = await discordRpcManager.updatePresence(body);
    return c.json(status);
  } catch (err) {
    return c.json(
      {
        error: err instanceof Error ? err.message : 'Invalid presence payload',
      },
      400
    );
  }
});

discordRoutes.post('/reconnect', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { clientId?: string };
  const status = await discordRpcManager.reconnectNow(body.clientId);
  return c.json(status);
});
