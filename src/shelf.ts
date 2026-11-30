/**
 * 模型货架：assets/catalog.json 里的每个模型，下到 <数据目录>/models/<id>/。
 * 下载：sources 按顺序试（{mirror} 没配就跳过），断点续传（.part），边下边算 sha256，大小和 sha256 都对才算下好。
 * 也可以从电脑里已有的文件导入：在给的目录里按「文件名 + 大小」找，sha256 对上就拷过来（同一块盘就建硬链接，不占空间）。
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
  msst?: { type: string; config: string; checkpoint: string; stem?: string };
  /** 下载后要额外放一份到哪里（可选；catalog 里目前没有条目用它） */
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
  pitch: boolean;
  key: 'auto' | 'none' | number;
  /**
   * 自定义链路：按顺序跑的步骤（id 见 assets/steps.json）。
   * 不给就按上面几个开关推默认链路；给了就以它为准（少了某一步就不跑那一步）。
   */
  steps?: Array<{ id: string; params?: Record<string, unknown> }>;
}

export interface ModelStatus {
  id: string;
  installed: boolean;
  bytes: number;
  /** 正在下：下了多少 */
  downloading?: { done: number; total: number; file: string };
  error?: string;
}

const UA = 'dsh-xiaoman-sing';

export class Shelf {
  private busy = new Map<string, { done: number; total: number; file: string }>();
  private errors = new Map<string, string>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(readonly catalog: Catalog, readonly dir: string, private readonly onChange: () => void, private readonly pretrain: () => string = () => '') {}

  /** 分离类模型的权重和 MSST 放一起（<数据目录>/msst/pretrain），别的模型在 <数据目录>/models/<id>/ */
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
      // 分离模型的 config yaml 由插件自带（assets/msst/configs），只看权重
      if (m.msst && /\.ya?ml$/i.test(f.name)) continue;
      // 分离类权重优先看 pretrain，老版本放在 models/<id>/ 的也认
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

  /** 下一个模型（排队，一次下一个）；已经下好的直接返回 */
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

  /** 断点续传下一个文件，边下边算 sha256；不对就删掉重来 */
  private async fetchFile(url: string, target: string, f: CatalogFile, progress: (done: number) => void): Promise<void> {
    const part = `${target}.part`;
    const hash = createHash('sha256');
    let have = (await stat(part).catch(() => null))?.size ?? 0;
    if (have > f.size) { await unlink(part).catch(() => {}); have = 0; }
    if (have > 0) {
      // 续传：先把已经下的那部分算进 sha256
      await new Promise<void>((resolve, reject) => createReadStream(part).on('data', (c) => hash.update(c)).on('end', resolve).on('error', reject));
    }
    // 超时只管「连上」这一段：挂在 fetch 上会把 body 一起中断，1.7GB 的模型下到一半就断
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
      // 这个源不支持续传：扔掉已下的，从头下
      await res.body.cancel().catch(() => {});
      await unlink(part).catch(() => {});
      return this.fetchFile(url, target, f, progress);
    }
    const out = createWriteStream(part, { flags: have ? 'a' : 'w' });
    // 磁盘满 / 文件被占时写盘会抛 'error'；没人接就会把整个 DSH 带崩
    const outErr = new Promise<never>((_, reject) => out.once('error', reject));
    let done = have;
    let last = 0;
    const reader = res.body.getReader();
    try {
      for (;;) {
        // 下载中途卡住 60 秒就算失败（换下一个源或下次续传）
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
    // sha256 留空 = 只校验大小（新模型还没算好指纹时用，老模型都有）
    if (f.sha256 && sha !== f.sha256) {
      await unlink(part).catch(() => {});
      throw new Error('校验不对（文件内容和预期的不一样）');
    }
    await rename(part, target);
  }

  /** 从电脑里已有的文件导入：在这些目录里（往下找三层）按文件名和大小找，sha256 对上就链接/拷贝过来。返回导入了哪些模型 */
  async importFrom(dirs: string[]): Promise<string[]> {
    const found = new Map<string, string>(); // "名字|大小" → 路径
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

/** 同一块盘建硬链接（不占空间），不行就拷贝 */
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
