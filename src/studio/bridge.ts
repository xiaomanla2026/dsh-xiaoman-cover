/** Small HTTP helpers for the resident voice-conversion bridge (same behaviour as the old Studio methods). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export function readBridgeToken(dataDir: string): string {
  try { return readFileSync(join(dataDir, 'bridge', 'token'), 'utf8').trim(); } catch { return ''; }
}

/** Ask the bridge to switch to ckpt when its current voice differs; fire-and-forget, never blocks learning. */
export function syncSvcModelRemote(base: string, token: string, ckpt: string): void {
  if (!ckpt) return;
  void (async () => {
    try {
      const h = await (await fetch(base + '/health', { signal: AbortSignal.timeout(1500) })).json() as { ckpt?: string | null };
      if (h?.ckpt === ckpt) return;
      const rr = await fetch(base + '/reload', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(token ? { 'x-svc-token': token } : {}) },
        body: JSON.stringify({ ckpt }),
        signal: AbortSignal.timeout(15000),
      });
      if (!rr.ok) console.warn('[dsh-xiaoman-cover] bridge reload failed HTTP ' + rr.status);
    } catch { /* bridge not up: the learning step naturally degrades to the original vocal */ }
  })();
}

/** Ask the bridge to unload its engine so learning can take the VRAM; failure is ignored. */
export async function restSvcRemote(base: string, token: string): Promise<void> {
  try {
    const r = await fetch(base + '/stop-engine', { method: 'POST', headers: { ...(token ? { 'x-svc-token': token } : {}) }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) console.warn('[dsh-xiaoman-cover] bridge stop-engine failed HTTP ' + r.status);
  } catch { /* bridge not up, or an old bridge without /stop-engine: ignore, learning proceeds */ }
}
