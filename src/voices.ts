/**
 * Her voices: one directory per voice <data dir>/voices/<id>/{model.pth, model.index, voice.json}.
 * model.pth is a copy of the model file at import time (.pt / .pth both work, stored under this unified name); the model actually used for voice conversion is loaded by the bridge itself.
 * Drag a file onto the web page to import; can also import from a path on the computer (for her inside DSH: when the user says "use this model", she hands over the path).
 */

import { copyFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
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

/** the voice directory must really live under the root directory: blocks ids like "..", ".", absolute paths. */
function voicePath(root: string, id: string): string | null {
  if (!ID.test(id) || id === '.' || id === '..') return null;
  const p = resolve(root, id);
  const r = resolve(root);
  return p.startsWith(r + sep) ? p : null;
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
    const all = await this.list();
    return all.find((v) => v.id === id) ?? all[0] ?? null;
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
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, kind === 'model' ? 'model.pth' : 'model.index'), bytes);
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
    await mkdir(dir, { recursive: true });
    const dest = join(dir, kind === 'model' ? 'model.pth' : 'model.index');
    const tmp = dest + '.part';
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
    await copyFile(pth, join(dir, 'model.pth'));
    const folder = join(pth, '..');
    const idx = (await readdir(folder).catch(() => [] as string[])).filter((f) => /\.index$/i.test(f));
    if (idx.length) await copyFile(join(folder, idx.length === 1 ? idx[0] : idx.find((f) => f.includes(basename(pth, '.pth'))) ?? idx[0]), join(dir, 'model.index'));
    await writeFile(join(dir, 'voice.json'), JSON.stringify({ name: name || basename(pth, '.pth'), addedAt: Date.now() }, null, 2));
    return vid;
  }

  async remove(id: string): Promise<void> {
    const p = voicePath(this.dir, id);
    if (!p) return;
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
