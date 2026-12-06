/**
 * Model shelf: every model in assets/catalog.json, downloaded to <data dir>/models/<id>/.
 * Download: try sources in order (skip {mirror} if not configured), resume (.part), compute sha256 while downloading, and only count as done when both size and sha256 match.
 * Can also import from files already on the computer: look in the given directories by "filename + size", and if the sha256 matches, copy it over (use a hard link when on the same disk, taking no extra space).
 */

import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { copyFile, link, mkdir, readdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface CatalogFile { name: string; size: number; sha256: string; sources: string[] }
export interface CatalogModel {
  id: string;
  step: string;
  name: string;
  license: string;
  note: string;
  /** runtime requirement beyond CUDA/ROCm, e.g. "flash-attn" */
  requires?: string;
  msst?: { type: string; config: string; checkpoint: string; stem?: string };
  /** where to put an extra copy after download (optional; no catalog entry uses it yet) */
  place?: Record<string, string>;
  files: CatalogFile[];
}
export interface Catalog {
  mirror: string;
  models: CatalogModel[];
  steps: Array<{ id: string; name: string; fixed?: boolean; required?: boolean; optional?: boolean; patch?: boolean; why?: string; modes?: string[] }>;
  recipes: Array<{ id: string; name: string; note: string; use: RecipeUse }>;
}
export interface RecipeUse {
  separate: string;
  karaoke: string | null;
  dereverb: string | null;
  lyrics: string | null;
  /** Voice conversion settings: infer_step and chunk length (seconds). */
  svc?: { step?: number; chunkSec?: number };
  pitch: boolean;
  key: 'auto' | 'none' | number;
  /** run OpenTune auto-tuning on the dry vocal before conversion (optional step) */
  opentune?: boolean;
  /**
   * Custom pipeline: steps to run in order (ids in assets/steps.json).
   * If omitted, infer the default pipeline from the switches above; if given, use it as-is (a missing step simply doesn't run).
   */
  steps?: Array<{ id: string; params?: Record<string, unknown> }>;
}

export interface ModelStatus {
  id: string;
  installed: boolean;
  bytes: number;
  /** currently downloading: how much is done */
  downloading?: { done: number; total: number; file: string };
  error?: string;
}

const UA = 'dsh-xiaoman-cover';

export class Shelf {
  private busy = new Map<string, { done: number; total: number; file: string }>();
  private errors = new Map<string, string>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(readonly catalog: Catalog, readonly dir: string, private readonly onChange: () => void, private readonly pretrain: () => string = () => '') {}

  /** weights of separation models live together with MSST (<data dir>/msst/pretrain); other models go to <data dir>/models/<id>/ */
  private target(m: CatalogModel, file?: string): string {
    if (m.msst && this.pretrain()) {
      const base = this.pretrain();
      return file ? join(base, file) : base;
    }
    return this.path(m.id, file);
  }

  model(id: string): CatalogModel | undefined {
    return this.catalog.models.find((m) => m.id === id);
  }

  path(id: string, file?: string): string {
    return file ? join(this.dir, id, file) : join(this.dir, id);
  }

  bytes(id: string): number {
    return this.model(id)?.files.reduce((s, f) => s + f.size, 0) ?? 0;
  }

  async installed(id: string): Promise<boolean> {
    const m = this.model(id);
    if (!m) return false;
    for (const f of m.files) {
      // the config yaml for separation models ships with the plugin (assets/msst/configs); only the weights are checked
      if (m.msst && /\.ya?ml$/i.test(f.name)) continue;
      // for separation weights prefer pretrain, but also accept older versions under models/<id>/
      const cands = m.msst && this.pretrain()
        ? [join(this.pretrain(), f.name), join(this.dir, id, f.name)]
        : [join(this.dir, id, f.name)];
      let hit = false;
      for (const p of cands) {
        const st = await stat(p).catch(() => null);
        if (st && st.size === f.size) { hit = true; break; }
      }
      if (!hit) return false;
    }
    return true;
  }

  async status(): Promise<ModelStatus[]> {
    return Promise.all(this.catalog.models.map(async (m) => ({
      id: m.id, installed: await this.installed(m.id), bytes: this.bytes(m.id),
      ...(this.busy.has(m.id) ? { downloading: this.busy.get(m.id)! } : {}),
      ...(this.errors.has(m.id) ? { error: this.errors.get(m.id)! } : {}),
    })));
  }

  /** next model (queued, one at a time); already-downloaded ones return immediately */
  download(id: string, mirror: string): Promise<void> {
    const job = this.queue.then(() => this.downloadNow(id, mirror));
    this.queue = job.catch(() => {});
    return job;
  }

  private async downloadNow(id: string, mirror: string): Promise<void> {
    const m = this.model(id);
    if (!m) throw new Error(`货架上没有 ${id}`);
    if (await this.installed(id)) return;
    this.errors.delete(id);
    const total = this.bytes(id);
    let base = 0;
    try {
      await mkdir(m.msst && this.pretrain() ? this.pretrain() : this.path(id), { recursive: true });
      for (const f of m.files) {
        const target = this.target(m, f.name);
        const st = await stat(target).catch(() => null);
        if (st?.size === f.size) { base += f.size; continue; }
        const sources = f.sources.map((s) => s.replace('{mirror}', mirror.replace(/\/$/, ''))).filter((s) => !s.startsWith('{') && !(s.startsWith('/') && !mirror));
        let lastErr = '没有能用的下载地址（国内镜像还没配置）';
        let ok = false;
        for (const url of sources.filter((s) => /^https?:\/\//.test(s))) {
          try {
            await this.fetchFile(url, target, f, (done) => { this.busy.set(id, { done: base + done, total, file: f.name }); this.onChange(); });
            ok = true;
            break;
          } catch (err) {
            lastErr = `${new URL(url).host}：${(err as Error).message}`;
          }
        }
        if (!ok) throw new Error(lastErr);
        base += f.size;
      }
    } catch (err) {
      this.errors.set(id, (err as Error).message);
      throw err;
    } finally {
      this.busy.delete(id);
      this.onChange();
    }
  }

  /** resume the next file, computing sha256 while downloading; delete and retry if it doesn't match */
  private async fetchFile(url: string, target: string, f: CatalogFile, progress: (done: number) => void): Promise<void> {
    const part = `${target}.part`;
    const hash = createHash('sha256');
    let have = (await stat(part).catch(() => null))?.size ?? 0;
    if (have > f.size) { await unlink(part).catch(() => {}); have = 0; }
    if (have > 0) {
      // resume: first fold the already-downloaded part into sha256
      await new Promise<void>((resolve, reject) => createReadStream(part).on('data', (c) => hash.update(c)).on('end', resolve).on('error', reject));
    }
    // the timeout only covers "connecting": attaching it to fetch would abort the body too, and a 1.7GB model would die halfway
    const ctl = new AbortController();
    const connectTimer = setTimeout(() => ctl.abort(), 30_000);
    let res: Response;
    try {
      res = await fetch(url, { headers: { 'User-Agent': UA, ...(have ? { Range: `bytes=${have}-` } : {}) }, redirect: 'follow', signal: ctl.signal });
    } finally {
      clearTimeout(connectTimer);
    }
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    if (have && res.status !== 206) {
      // this source doesn't support resuming: throw away the partial download and start over
      await res.body.cancel().catch(() => {});
      await unlink(part).catch(() => {});
      return this.fetchFile(url, target, f, progress);
    }
    const out = createWriteStream(part, { flags: have ? 'a' : 'w' });
    // writing to disk throws 'error' when the disk is full / the file is locked; with no handler it would crash the whole DSH
    const outErr = new Promise<never>((_, reject) => out.once('error', reject));
    let done = have;
    let last = 0;
    const reader = res.body.getReader();
    try {
      for (;;) {
        // stuck for 60 seconds mid-download counts as failure (switch to the next source or resume next time)
        let timer: ReturnType<typeof setTimeout> | undefined;
        const chunk = await Promise.race([
          reader.read(),
          outErr,
          new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error('下载卡住了')), 60_000); }),
        ]).finally(() => clearTimeout(timer));
        if (chunk.done) break;
        hash.update(chunk.value);
        done += chunk.value.length;
        if (!out.write(chunk.value)) await new Promise<void>((r) => out.once('drain', () => r()));
        if (Date.now() - last > 400) { last = Date.now(); progress(done); }
      }
    } finally {
      await new Promise((r) => out.end(r));
    }
    progress(done);
    if (done !== f.size) throw new Error(`大小不对（${done} / ${f.size}）`);
    const sha = hash.digest('hex');
    // empty sha256 = only verify the size (used for new models whose fingerprint isn't computed yet; older models all have one)
    if (f.sha256 && sha !== f.sha256) {
      await unlink(part).catch(() => {});
      throw new Error('校验不对（文件内容和预期的不一样）');
    }
    await rename(part, target);
  }

  /** import from files already on the computer: look in these directories (three levels deep) by filename and size; link/copy over when sha256 matches. Returns which models were imported */
  async importFrom(dirs: string[]): Promise<string[]> {
    const found = new Map<string, string>(); // "name|size" → path
    const walk = async (dir: string, depth: number) => {
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const e of entries) {
        const p = join(dir, e.name);
        if (e.isDirectory() && depth < 3) await walk(p, depth + 1);
        else if (e.isFile()) {
          const st = await stat(p).catch(() => null);
          if (st) found.set(`${e.name}|${st.size}`, p);
        }
      }
    };
    for (const d of dirs) await walk(d, 0);
    const done: string[] = [];
    for (const m of this.catalog.models) {
      if (await this.installed(m.id)) continue;
      const hits = m.files.map((f) => found.get(`${f.name}|${f.size}`));
      if (hits.some((h) => !h)) continue;
      let ok = true;
      for (let i = 0; i < m.files.length && ok; i++) {
        if (m.files[i].sha256 && (await sha256(hits[i]!)) !== m.files[i].sha256) ok = false;
      }
      if (!ok) continue;
      await mkdir(m.msst && this.pretrain() ? this.pretrain() : this.path(m.id), { recursive: true });
      for (let i = 0; i < m.files.length; i++) await linkOrCopy(hits[i]!, this.target(m, m.files[i].name));
      done.push(m.id);
    }
    this.onChange();
    return done;
  }
}

export function sha256(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = createHash('sha256');
    createReadStream(file).on('data', (c) => h.update(c)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
}

/** hard link when on the same disk (taking no extra space), otherwise copy */
export async function linkOrCopy(from: string, to: string): Promise<void> {
  if (existsSync(to)) await unlink(to).catch(() => {});
  try {
    await link(from, to);
  } catch {
    await copyFile(from, to);
  }
}

export async function loadCatalog(file: string): Promise<Catalog> {
  return JSON.parse(await readFile(file, 'utf8')) as Catalog;
}

export async function writeJson(file: string, value: unknown): Promise<void> {
  await writeFile(file, JSON.stringify(value, null, 2));
}
