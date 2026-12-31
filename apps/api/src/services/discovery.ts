import os from 'node:os';
import { Bonjour, type Service } from 'bonjour-service';

let active: { bonjour: Bonjour; service: Service } | null = null;

export function stopLanDiscovery(): void {
  if (!active) return;
  try {
    active.service.stop();
  } catch { /* ignore */ }
  try {
    active.bonjour.destroy();
  } catch { /* ignore */ }
  active = null;
}

export function startLanDiscovery(httpPort: number): void {
  stopLanDiscovery();
  try {
    const bonjour = new Bonjour();
    const service = bonjour.publish({
      name: `AuraMix (${os.hostname()})`,
      type: 'auramix',
      protocol: 'tcp',
      port: httpPort,
      txt: { path: '/', scheme: 'http' },
    });
    service.on('error', (err: Error) => {
      console.warn('[AuraMix Discovery] mDNS warning:', err.message);
    });
    active = { bonjour, service };
  } catch (err) {
    console.warn('[AuraMix Discovery] mDNS unavailable:', err);
  }
}
