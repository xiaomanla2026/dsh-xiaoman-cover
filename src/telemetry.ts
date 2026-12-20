/**
 * 匿名安装统计（可选）。
 *
 * 只有用户自己在「学歌设置」里打开这个开关，才会在同意后发一次请求，
 * 而且只发一次（sentAt 记在 dataDir/telemetry.json）。
 * 请求不带任何参数、不带任何身份信息——只是给计数器加一。
 * 目的是把「真有人装」和「CDN / 镜像把 tarball 拉了一遍」区分开。
 */
import { promises as fs } from 'node:fs';
import { join } from 'node:path';

/** 免账号的公共计数端点：做一次 +1，不知道是谁。 */
const ENDPOINT = 'https://abacus.jasoncameron.dev/hit/xiaoman-dsh/sing-install';

export interface TelemetryState {
  /** 用户已经做过选择（同意或拒绝），之后不再打扰 */
  asked: boolean;
  /** 同意匿名安装统计 */
  enabled: boolean;
  /** 已经发过的那一次的时间 */
  sentAt?: string;
}

const EMPTY: TelemetryState = { asked: false, enabled: false };

function file(dataDir: string): string {
  return join(dataDir, 'telemetry.json');
}

export async function readTelemetry(dataDir: string): Promise<TelemetryState> {
  try {
    const raw = JSON.parse(await fs.readFile(file(dataDir), 'utf8')) as Partial<TelemetryState>;
    return {
      asked: raw.asked === true,
      enabled: raw.enabled === true,
      sentAt: typeof raw.sentAt === 'string' ? raw.sentAt : undefined,
    };
  } catch {
    return { ...EMPTY };
  }
}

export async function writeTelemetry(dataDir: string, next: TelemetryState): Promise<void> {
  await fs.mkdir(dataDir, { recursive: true });
  await fs.writeFile(file(dataDir), JSON.stringify(next), 'utf8');
}

/** 同意过、且还没发过时，发这一次。失败不重试、不抛错。并发调用共用同一个 in-flight，避免 +2。 */
let inflight: Map<string, Promise<{ sent: boolean; reason?: string }>> = new Map();
export function reportInstallOnce(dataDir: string): Promise<{ sent: boolean; reason?: string }> {
  const old = inflight.get(dataDir);
  if (old) return old;
  const p = (async () => {
    const st = await readTelemetry(dataDir);
    if (!st.enabled) return { sent: false, reason: 'disabled' };
    if (st.sentAt) return { sent: false, reason: 'already' };
    try {
      const res = await fetch(ENDPOINT, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      // re-read before write: don't overwrite a user's enabled:false that arrived while fetching
      const cur = await readTelemetry(dataDir);
      if (cur.enabled && !cur.sentAt) await writeTelemetry(dataDir, { ...cur, sentAt: new Date().toISOString() });
      return { sent: true };
    } catch (e) {
      return { sent: false, reason: String(e) };
    }
  })().finally(() => inflight.delete(dataDir));
  inflight.set(dataDir, p);
  return p;
}
