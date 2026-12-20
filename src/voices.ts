/**
 * Her voices: one directory per voice <data dir>/voices/<id>/{model.pth, model.index, voice.json}.
 * model.pth is a copy of the model file at import time (.pt / .pth both work, stored under this unified name); the model actually used for voice conversion is loaded by the bridge itself.
 * Drag a file onto the web page to import; can also import from a path on the computer (for her inside DSH: when the user says "use this model", she hands over the path).
 */

import { copyFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { basename, join, resolve, sep } from 'node:path';

export interface Voice {
  id: string;
  name: string;
  model: string;
  index?: string;
  indexRate?: number;
  addedAt: number;
}

const ID = /^[\w.-]{1,60}$/;
/** 这些名字是 voices/ 下的非音色目录（训练语料），绝不能被当音色删除/覆写 */
const RESERVED = new Set(['train']);

/** the voice directory must really live under the root directory: blocks ids like "..", ".", absolute paths. */
function voicePath(root: string, id: string): string | null {
  if (!ID.test(id) || id === '.' || id === '..' || RESERVED.has(id.toLowerCase())) return null;
  const p = resolve(root, id);
  const r = resolve(root);
  return p.startsWith(r + sep) ? p : null;
}

/** 已存在的音色目录必须真的有 voice.json + model.pth；新建上传不能写进保留/任意目录 */
function isVoiceDir(dir: string): boolean {
  return existsSync(join(dir, 'voice.json')) && existsSync(join(dir, 'model.pth'));
}

export class Voices {
  constructor(private readonly dir: string) {}

  async list(): Promise<Voice[]> {
    const names = await readdir(this.dir).catch(() => [] as string[]);
    const out: Voice[] = [];
    for (const id of names) {
      try {
        const meta = JSON.parse(await readFile(join(this.dir, id, 'voice.json'), 'utf8'));
        const model = join(this.dir, id, 'model.pth');
        const index = join(this.dir, id, 'model.index');
        if (!(await stat(model).catch(() => null))) continue;
        out.push({ id, name: meta.name ?? id, model, ...((await stat(index).catch(() => null)) ? { index } : {}), indexRate: meta.indexRate, addedAt: meta.addedAt ?? 0 });
      } catch { /* not a voice directory */ }
    }
    return out.sort((a, b) => b.addedAt - a.addedAt);
  }

  async get(id: string | null): Promise<Voice | null> {
    if (!id) return null;
    const all = await this.list();
    return all.find((v) => v.id === id) ?? null;
  }

  private newId(name: string): string {
    const base = name.replace(/\.(pth|pt|index)$/i, '').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'voice';
    return `${base}-${Date.now().toString(36)}`;
  }

  /** web upload: write the file contents directly. kind is either model or index */
  async put(id: string | null, name: string, kind: 'model' | 'index', bytes: Uint8Array): Promise<string> {
    let vid = this.newId(name);
    if (id) {
      if (!voicePath(this.dir, id)) throw new Error('声音 id 不合法');
      vid = id;
    }
    const dir = voicePath(this.dir, vid);
    if (!dir) throw new Error('声音 id 不合法');
    if (id && !isVoiceDir(dir)) throw new Error('只能给已有音色补传文件');
    await mkdir(dir, { recursive: true });
    const dest = join(dir, kind === 'model' ? 'model.pth' : 'model.index');
    const tmp = dest + `.part-${process.pid}-${Date.now()}`;
    await writeFile(tmp, bytes); await rename(tmp, dest);
    const metaFile = join(dir, 'voice.json');
    const meta = await readFile(metaFile, 'utf8').then(JSON.parse).catch(() => ({ name: name.replace(/\.(pth|index)$/i, ''), addedAt: Date.now() }));
    await writeFile(metaFile, JSON.stringify(meta, null, 2));
    return vid;
  }

  /**
   * web upload, streamed: a 1 GB voice model must not sit in memory first (request.arrayBuffer() would).
   * Writes straight to <dir>/model.* via a .part file; over 2 GB or under 1 KB is rejected and cleaned up.
   */
  async putStream(id: string | null, name: string, kind: 'model' | 'index', body: ReadableStream<Uint8Array>): Promise<string> {
    let vid = this.newId(name);
    if (id) {
      if (!voicePath(this.dir, id)) throw new Error('声音 id 不合法');
      vid = id;
    }
    const dir = voicePath(this.dir, vid);
    if (!dir) throw new Error('声音 id 不合法');
    if (id && !isVoiceDir(dir)) throw new Error('只能给已有音色补传文件');
    await mkdir(dir, { recursive: true });
    const dest = join(dir, kind === 'model' ? 'model.pth' : 'model.index');
    const tmp = dest + `.part-${process.pid}-${Date.now()}`;
    let n = 0;
    try {
      const stream = Readable.fromWeb(body as Parameters<typeof Readable.fromWeb>[0]);
      await pipeline(stream, async function* (src: AsyncIterable<Buffer>) {
        for await (const chunk of src) {
          n += chunk.length;
          if (n > 2_000_000_000) throw new Error('文件太大了（音色模型一般不到 1 GB）');
          yield chunk;
        }
      }, createWriteStream(tmp));
      if (n < 1000) throw new Error('文件是空的');
      await rename(tmp, dest);
    } catch (e) {
      await rm(tmp, { force: true }).catch(() => undefined);
      throw e;
    }
    const metaFile = join(dir, 'voice.json');
    const meta = await readFile(metaFile, 'utf8').then(JSON.parse).catch(() => ({ name: name.replace(/\.(pth|index)$/i, ''), addedAt: Date.now() }));
    await writeFile(metaFile, JSON.stringify(meta, null, 2));
    return vid;
  }

  /** import from a path on the computer (.pth or .pt; bring along the same-named or only .index next to the .pth) */
  async importPath(pth: string, name?: string): Promise<string> {
    if (!/\.pth?$/i.test(pth)) throw new Error('声音模型是 .pt 或 .pth 文件');
    const vid = this.newId(name || basename(pth));
    const dir = join(this.dir, vid);
    await mkdir(dir, { recursive: true });
    const tmpModel = join(dir, `model.pth.part-${process.pid}-${Date.now()}`);
    await copyFile(pth, tmpModel); await rename(tmpModel, join(dir, 'model.pth'));
    const folder = join(pth, '..');
    const stem = basename(pth).replace(/\.pth?$/i, '');
    const idx = (await readdir(folder).catch(() => [] as string[])).filter((f) => /\.index$/i.test(f));
    if (idx.length) {
      const exact = idx.find((f) => f.toLowerCase() === `${stem}.index`.toLowerCase());
      const match = exact ?? (idx.length === 1 ? idx[0] : idx.find((f) => f.toLowerCase().includes(stem.toLowerCase())));
      if (!match) throw new Error('这个目录里有多个 .index，找不到与模型同名的那个');
      const tmpIdx = join(dir, `model.index.part-${process.pid}-${Date.now()}`);
      await copyFile(join(folder, match), tmpIdx); await rename(tmpIdx, join(dir, 'model.index'));
    }
    await writeFile(join(dir, 'voice.json'), JSON.stringify({ name: name || stem, addedAt: Date.now() }, null, 2));
    return vid;
  }

  async remove(id: string): Promise<void> {
    const p = voicePath(this.dir, id);
    if (!p) throw new Error('声音 id 不合法');
    // 只删真正的音色目录（有 voice.json + model.pth），绝不递归删 voices/train 这类语料目录
    if (!isVoiceDir(p)) throw new Error('这个目录不是音色');
    await rm(p, { recursive: true, force: true });
  }

  async rename(id: string, name: string): Promise<void> {
    const p = voicePath(this.dir, id);
    if (!p) throw new Error('声音 id 不合法');
    const metaFile = join(p, 'voice.json');
    const meta = JSON.parse(await readFile(metaFile, 'utf8'));
    await writeFile(metaFile, JSON.stringify({ ...meta, name: name.slice(0, 40) }, null, 2));
  }
}
