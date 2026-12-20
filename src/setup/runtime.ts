/** setup 的底层工具：校验文件、GPU 探测、命令执行、下载与解压。与 Setup 类解耦，单独可测。 */
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, createReadStream, createWriteStream, existsSync, openSync, readSync, closeSync, readFileSync, statSync } from 'node:fs';
import { chmod, copyFile, cp, link, mkdir, readFile, readdir, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import type { Gpu } from './constants';

export function verifyFile(p: string, size: number, sha256?: string): boolean {
  if (!existsSync(p) || statSync(p).size !== size) return false;
  if (!sha256) return true;
  const h = createHash('sha256');
  const fd = openSync(p, 'r');
  try {
    const buf = Buffer.alloc(4 * 1024 * 1024);
    let n: number;
    while ((n = readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n));
  } finally {
    closeSync(fd);
  }
  return h.digest('hex') === sha256;
}

export const DEPS_CHECK = 'import librosa, soundfile, torchcrepe, faiss, faster_whisper, resampy, numpy, scipy, transformers, pedalboard, loralib';

export const CHECK = `
import json, torch, librosa, faiss, faster_whisper, einops, rotary_embedding_torch, PoPE_pytorch, ml_collections, transformers
ok = torch.cuda.is_available()
print(json.dumps({"torch": torch.__version__, "cuda": ok, "device": torch.cuda.get_device_name(0) if ok else None}))
`;

/** nvidia-smi may not be in PATH: on WSL it's in /usr/lib/wsl/lib, on Windows in System32 */
export const NVIDIA_SMI = ['nvidia-smi', '/usr/lib/wsl/lib/nvidia-smi', 'C:\\Windows\\System32\\nvidia-smi.exe', 'C:\\Program Files\\NVIDIA Corporation\\NVSMI\\nvidia-smi.exe'];

export async function detectGpu(): Promise<Gpu | null> {
  for (const smi of NVIDIA_SMI) {
    try {
      const out = await run(smi, ['--query-gpu=name,memory.total,driver_version', '--format=csv,noheader,nounits'], process.env);
      const rows = out.trim().split(/\r?\n/).map((l) => l.split(',').map((x) => x.trim()));
      // if CUDA_VISIBLE_DEVICES is set, look at the card it points to
      const pick = Number(process.env.CUDA_VISIBLE_DEVICES?.split(',')[0]);
      const [name, mem, driver] = rows[Number.isInteger(pick) && rows[pick] ? pick : 0];
      if (name) return { name, memoryMB: Number(mem) || 0, driver, vendor: 'nvidia' };
    } catch { /* try the next location */ }
  }
  // Linux: no nvidia-smi / powershell — read the DRM sysfs; an AMD card shows vendor 0x1002
  if (process.platform === 'linux') {
    try {
      for (const entry of await readdir('/sys/class/drm')) {
        if (!/^card\d+$/.test(entry)) continue;
        const dev = join('/sys/class/drm', entry, 'device');
        try {
          if ((await readFile(join(dev, 'vendor'), 'utf8')).trim() !== '0x1002') continue;
          // amdgpu exposes the codename ("Navi 31") in product_name; the marketing name only lives in lspci
          let name = await readFile(join(dev, 'product_name'), 'utf8').then((s) => s.trim(), () => '');
          const out = await run('lspci', ['-nn'], process.env).catch(() => '');
          const line = out.split(/\r?\n/).find((l) => /VGA|3D controller|Display controller/.test(l) && /1002:/.test(l));
          const m = line?.match(/AMD\/ATI\]\s+(.+?)\s+\[1002:[0-9a-f]{4}\]/i);
          if (m) name = m[1];
          const mem = Number(await readFile(join(dev, 'mem_info_vram_total'), 'utf8').then((s) => s.trim(), () => '0'));
          return { name: name || 'AMD Radeon', memoryMB: Number.isFinite(mem) && mem > 0 ? Math.round(mem / 1048576) : 0, driver: '', vendor: 'amd' };
        } catch { /* next card */ }
      }
    } catch { /* no /sys/class/drm */ }
  }
  // with no NVIDIA card, check for an AMD card (on Windows query the card name with CIM)
  try {
    const out = await run('powershell.exe', ['-NoProfile', '-Command', "Get-CimInstance Win32_VideoController | Where-Object { $_.Name -match 'AMD|Radeon' } | Select-Object -First 1 -ExpandProperty Name"], process.env);
    const name = out.trim();
    let mem = 0;
    try {
      // AdapterRAM is 32-bit and caps near 4GB on big cards; the display-adapter class key keeps a 64-bit QWORD (bytes)
      const q = (await run('powershell.exe', ['-NoProfile', '-Command', "Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0*' -ErrorAction SilentlyContinue | ForEach-Object { $_.'HardwareInformation.qwMemorySize' } | Where-Object { $_ -gt 0 } | Sort-Object -Descending | Select-Object -First 1"], process.env)).trim();
      const bytes = Number(q);
      if (Number.isFinite(bytes) && bytes > 0) mem = Math.round(bytes / 1048576);
    } catch { /* stay 0; the caller then picks the safest chunk size */ }
    if (name) return { name, memoryMB: mem, driver: '', vendor: 'amd' };
  } catch { /* treat it as absent if we can't find out */ }
  return null;
}

/** AMD card model → the device kernel package to install (gfx architecture). Fall back to RDNA3 if unrecognized. */
/** AMD card → ROCm mirror channel (NJU divides by card generation). Fall back to RDNA3 discrete if unrecognized. */
export function amdChannel(name: string): string {
  if (/9070|9060|9050/.test(name)) return 'gfx120X-all';
  if (/7\d{3}/.test(name)) return 'gfx110X-all';
  if (/6\d{3}/.test(name)) return 'gfx103X-all';
  return 'gfx110X-all';
}

/** run a command, return the output on success; on failure include the last few lines */
export function run(cmd: string, args: string[], env: NodeJS.ProcessEnv): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    child.stdout.setEncoding('utf8').on('data', (c: string) => { out = (out + c).slice(-20000); });
    child.stderr.setEncoding('utf8').on('data', (c: string) => { err = (err + c).slice(-4000); });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(`${cmd.split(/[\\/]/).pop()} 失败（${code}）：${(err || out).trim().split('\n').slice(-6).join(' / ')}`))));
  });
}


/** try each mirror in order (domestic first); throws the last error when all fail */
export async function downloadAny(urls: string[], dest: string): Promise<void> {
  // 2026-12-20：多个镜像时先走「多镜像分片」下载：每片从最快的可用镜像取，某片慢/失败立刻换下一个镜像（不再死等一个慢代理）；
  // 分片方式不行（探测不到大小、所有镜像都失败等）再退回原来的逐个镜像单线程下载。
  if (urls.length > 1) {
    try { if (await chunkedDownload(urls, dest)) return; } catch { /* fall back below */ }
  }
  let lastErr: Error | null = null;
  for (const u of urls) {
    try { await downloadTo(u, dest); return; } catch (e) { lastErr = e as Error; }
  }
  throw lastErr ?? new Error('下载失败');
}

/**
 * 2026-12-20：统一「下载 + 强制校验」。所有一键准备/运行时的公开下载都走这里：
 *  - 下完必须大小完全一致；给了 sha256 就必须内容哈希一致，否则删掉换下一个镜像重试；
 *  - 全部镜像失败时抛出一个看得懂的错误（哪个文件、期望/实际大小或哈希），界面会把 prepareError 显示出来，不再静默用坏文件。
 */
export async function downloadVerified(urls: string[], dest: string, expect: { name?: string; size?: number; sha256?: string }): Promise<void> {
  const label = expect.name || dest.split(/[\\/]/).pop() || dest;
  const check = (): string | null => {
    let st;
    try { st = statSync(dest); } catch { return '文件没写出来'; }
    if (expect.size !== undefined && st.size !== expect.size) return `大小不对（下到 ${st.size} 字节，应为 ${expect.size} 字节）`;
    if (expect.sha256) {
      let got = '';
      try { got = createHash('sha256').update(readFileSync(dest)).digest('hex'); } catch (e) { return '读不出文件：' + String((e as Error)?.message || e).slice(0, 60); }
      if (got !== expect.sha256) return `SHA-256 校验不对（下到 ${got.slice(0, 12)}…，应为 ${expect.sha256.slice(0, 12)}…）`;
    }
    return null;
  };
  let lastErr = '';
  for (const u of urls) {
    try {
      await rm(dest, { force: true }).catch(() => '');
      await downloadAny([u], dest);
      const bad = check();
      if (!bad) return;
      lastErr = bad;
      await rm(dest, { force: true }).catch(() => '');
    } catch (e) {
      lastErr = String((e as Error)?.message || e).slice(0, 200);
      await rm(dest, { force: true }).catch(() => '');
    }
  }
  throw new Error(`${label} 下载/校验失败：${lastErr || '所有下载源都失败了'}`);
}

/**
 * multi-connection download for big files: probe size, fetch several ranges in parallel, then stitch. false = caller falls back to a plain download.
 * 2026-12-20 提速（AudioCPP 87MB 运行包曾因 gh-proxy 一个分片只有几十 KB/s 拖了 4 分钟）：
 *  - 可用镜像列表：每片按「探测到 Content-Length 的那个镜像优先，其余轮换」逐个试；单个连接低于 256KB/s 持续 10 秒就掐掉换镜像；
 *  - 分片更细：≥64MB 的文件分 4~6 片（原来是 2 片、每片 128MB 起），4 条连接并行拉 github 直链能把带宽吃满；
 *  - 不再对慢镜像做 3 次重试（每次都白等），失败就直接换下一个镜像。
 */
export async function chunkedDownload(urlOrUrls: string | string[], dest: string): Promise<boolean> {
  const urls = (Array.isArray(urlOrUrls) ? urlOrUrls : [urlOrUrls]).filter(Boolean);
  const part = dest + '.part';
  let total = 0;
  let primary = '';
  for (const u of urls) {
    try {
      const out = await run('curl', ['-sIL', '--connect-timeout', '8', '--max-time', '12', u], process.env);
      const m = out.match(/content-length:\s*(\d+)/i);
      if (m && Number(m[1]) > 0) { total = Number(m[1]); primary = u; break; }
    } catch { /* try next mirror for size probe */ }
  }
  if (!(total >= 64 * 1024 * 1024)) return false; // 小文件不值得分片；>=64MB 才分
  const MB = 1024 * 1024;
  const n = Math.min(6, Math.max(4, Math.ceil(total / (64 * MB))));
  const size = Math.ceil(total / n);
  const ordered = primary ? [primary, ...urls.filter((u) => u !== primary)] : urls;
  const chunks: string[] = [];
  const jobs: Promise<boolean>[] = [];
  for (let i = 0; i < n; i++) {
    const a = i * size;
    const b = Math.min(total - 1, (i + 1) * size - 1);
    const f = part + '.' + i;
    chunks.push(f);
    jobs.push(new Promise<boolean>((resolve) => {
      // 每片都先试探测到大小的 primary 镜像；慢了/失败了再按轮换顺序试其它镜像（每个镜像这一片只试一次）
      const others = urls.filter((u) => u !== primary);
      const finalUrls: string[] = [];
      if (primary) finalUrls.push(primary);
      for (let k = 0; k < others.length; k++) finalUrls.push(others[(i + k) % others.length]);
      if (!finalUrls.length) for (let k = 0; k < urls.length; k++) finalUrls.push(urls[(i + k) % urls.length]);
      let idx = 0; let settled = false;
      const finish = (ok: boolean) => { if (settled) return; settled = true; resolve(ok); };
      const next = () => {
        if (idx >= finalUrls.length) { finish(false); return; }
        const u = finalUrls[idx++];
        let ch: ReturnType<typeof spawn>;
        try {
          ch = spawn('curl', [
            '-L', '--fail', '--connect-timeout', '12',
            '--speed-limit', '262144', '--speed-time', '10', // 低于 256KB/s 持续 10 秒就放弃这个镜像
            '-s', '-r', a + '-' + b, '-o', f, u,
          ], { windowsHide: true, stdio: 'ignore' });
        } catch { next(); return; }
        ch.on('error', () => next());
        ch.on('close', (code) => { if (code === 0) finish(true); else next(); });
      };
      next();
    }));
  }
  const oks = await Promise.all(jobs);
  if (!oks.every(Boolean)) {
    await Promise.all(chunks.map((f) => rm(f, { force: true }).catch(() => '')));
    return false;
  }
  const stitched = await new Promise<boolean>((resolve) => {
    const out = createWriteStream(part);
    let i = 0;
    const next = () => {
      if (i >= chunks.length) { out.end(() => resolve(true)); return; }
      const rs = createReadStream(chunks[i++]);
      rs.on('error', () => resolve(false));
      rs.pipe(out, { end: false });
      rs.on('end', next);
    };
    out.on('error', () => resolve(false));
    next();
  });
  await Promise.all(chunks.map((f) => rm(f, { force: true }).catch(() => '')));
  if (!stitched || !existsSync(part) || statSync(part).size !== total) {
    await rm(part, { force: true }).catch(() => '');
    return false;
  }
  await rename(part, dest);
  return true;
}

/** stream-download to a file (write .part first, rename when done; stuck for 2 minutes counts as failure, delete and retry) */
export async function downloadTo(url: string, dest: string): Promise<void> {
  if (await chunkedDownload(url, dest)) return;
  const part = dest + '.part';
  // use the system curl first: at the same URL, curl measured 11–34MB/s while Node's fetch only got 0.1MB/s (very common on Windows)
  const ok = await new Promise<boolean>((resolve) => {
    let p: ReturnType<typeof spawn>;
    try {
      p = spawn(
        'curl',
        [
          '-L', '--fail',
          '--retry', '3', '--retry-delay', '2', '--retry-all-errors',
          '--connect-timeout', '20',
          '--speed-limit', '50000', '--speed-time', '60',
          '-C', '-',
          '-s', '-o', part, url,
        ],
        { windowsHide: true, stdio: 'ignore' },
      );
    } catch {
      resolve(false);
      return;
    }
    p.on('error', () => resolve(false));
    p.on('close', (code) => resolve(code === 0));
  });
  if (ok && existsSync(part) && statSync(part).size > 0) {
    await rename(part, dest);
    return;
  }
  await rm(part, { force: true }).catch(() => '');
  // fall back to fetch streaming when curl is unavailable (or fails)
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(600_000) });
  if (!res.ok || !res.body) throw new Error(`下载失败 HTTP ${res.status}`);
  const out = createWriteStream(part);
  const reader = res.body.getReader();
  try {
    for (;;) {
      const chunk = await Promise.race([reader.read(), new Promise<never>((_, rej) => setTimeout(() => rej(new Error('下载卡住了')), 120_000))]);
      if (chunk.done) break;
      if (!out.write(chunk.value)) await new Promise<void>((r) => out.once('drain', () => r()));
    }
  } catch (err) {
    await new Promise((r) => out.end(r));
    await unlink(part).catch(() => '');
    throw err;
  }
  await new Promise((r) => out.end(r));
  await rename(part, dest);
}

/** extract one file from a zip (only stored / deflate, enough for wheels) */
export function unzipOne(zip: Buffer, match: (name: string) => boolean): Buffer | null {
  // find the end of central directory
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65557); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return null;
  const count = zip.readUInt16LE(eocd + 10);
  let p = zip.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (zip.readUInt32LE(p) !== 0x02014b50) return null;
    const method = zip.readUInt16LE(p + 10);
    const csize = zip.readUInt32LE(p + 20);
    const nameLen = zip.readUInt16LE(p + 28), extraLen = zip.readUInt16LE(p + 30), commentLen = zip.readUInt16LE(p + 32);
    const local = zip.readUInt32LE(p + 42);
    const name = zip.toString('utf8', p + 46, p + 46 + nameLen);
    if (match(name)) {
      const lNameLen = zip.readUInt16LE(local + 26), lExtraLen = zip.readUInt16LE(local + 28);
      const data = zip.subarray(local + 30 + lNameLen + lExtraLen, local + 30 + lNameLen + lExtraLen + csize);
      return method === 0 ? Buffer.from(data) : inflateRawSync(data);
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}
