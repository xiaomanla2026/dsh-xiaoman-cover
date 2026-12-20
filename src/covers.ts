/**
 * Covers: use Bilibili video covers. On first request query Bilibili (the video info API needs no login), store to <data dir>/covers/<BV>.jpg, and read it directly afterwards.
 * Only one lookup per BV number at a time; remember failures and don't retry for an hour.
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const RETRY_MS = 60 * 60 * 1000;

export class Covers {
  private inflight = new Map<string, Promise<Uint8Array | null>>();
  private failedAt = new Map<string, number>();

  /** at most 3 lookups at once, so a library suddenly scrolling out hundreds of covers doesn't hammer the Bilibili API */
  private running = 0;
  private waiting: (() => void)[] = [];

  constructor(private readonly dir: string) {}

  private async slot<T>(job: () => Promise<T>): Promise<T> {
    if (this.running >= 3) await new Promise<void>((resolve) => this.waiting.push(resolve));
    this.running++;
    try {
      return await job();
    } finally {
      this.running--;
      this.waiting.shift()?.();
    }
  }

  async get(bvid: string): Promise<Uint8Array | null> {
    const file = join(this.dir, `${bvid}.jpg`);
    const cached = await readFile(file).catch(() => null);
    if (cached) return cached;
    if (Date.now() - (this.failedAt.get(bvid) ?? 0) < RETRY_MS) return null;
    let job = this.inflight.get(bvid);
    if (!job) {
      job = this.slot(() => this.fetchCover(bvid, file)).finally(() => this.inflight.delete(bvid));
      this.inflight.set(bvid, job);
    }
    return job;
  }

  /** Locally learned songs have no Bilibili cover: search the web by title + artist for an album cover (QQ Music first, NetEase Cloud Music as fallback). */
  async search(title: string, artist: string, durationSec?: number): Promise<Uint8Array | null> {
    const q = [title, artist].map((s) => (s ?? '').trim()).filter(Boolean).join(' ');
    if (!q) return null;
    // 只从线上搜（本地音频的内嵌图常被换成广告，绝不提）；QQ 优先（专辑封面最全），网易云兜底
    return (await this.fetchQqCover(q, title, artist, durationSec).catch(() => null)) ?? (await this.fetchNeteaseCover(q, title, artist, durationSec).catch(() => null));
  }

  /** 同一个歌名有好几个版本时，用时长相认（±3 秒）：我们自己的歌有准确时长，比只看标题可靠得多 */
  private sameDuration(a: number, b?: number): boolean {
    if (typeof b !== 'number' || !(b > 0) || !(a > 0)) return true;
    // 同一首歌的时长差常来自片头/静音（本地 390s vs 线上 395s），按比例放宽到约 2%（至少 5 秒）
    return Math.abs(a - b) <= Math.max(5, b * 0.02);
  }

  /** does the search result match the wanted song: titles contain each other, and if there is an artist it must match too (so we don't take someone else's cover when the search misses). */
  private isSameSong(name: string, singer: string, title: string, artist: string): boolean {
    const norm = (s: string) => (s ?? '').replace(/[\s\-_·.,，。!！?？'"“”‘’()（）\[\]【】]/g, '').toLowerCase();
    const n = norm(name);
    const t = norm(title);
    if (!n || !t) return false;
    // 伴奏/纯音乐版的专辑图不是原唱封面，跳过（「我的路」第一条就是伴奏版）
    if (/伴奏|纯音乐|instrumental|karaoke|off\s*vocal/i.test(name)) return false;
    // exact match; or the result title is longer ("轻轻 (电视剧版)"); or the result title is shorter but long enough (prevents substring false matches like "xyz")
    if (!(n === t || (n.includes(t) && t.length >= 3) || (t.includes(n) && n.length >= 4))) return false;
    if (!artist) return true;
    const sg = norm(singer);
    const a = norm(artist);
    return !sg || sg.includes(a) || a.includes(sg);
  }

  private async fetchQqCover(q: string, title: string, artist: string, durationSec?: number): Promise<Uint8Array | null> {
    const url = `https://c.y.qq.com/soso/fcgi-bin/client_search_cp?w=${encodeURIComponent(q)}&format=json&n=5&cr=1&p=1&new_json=1`;
    const j = (await fetch(url, { headers: { 'user-agent': UA, referer: 'https://y.qq.com/' }, signal: AbortSignal.timeout(8_000) }).then((r) => r.json())) as {
      data?: { song?: { list?: Array<{ albummid?: string; albumMid?: string; album?: { mid?: string } }> } };
    };
    for (const s of j.data?.song?.list ?? []) {
      // 2026-12-20：new_json=1 的 QQ 搜索把专辑 mid 叫 albumMid（驼峰），没有 albummid / album.mid；只认旧字段会一张封面都找不到（玲珑就是因此落回默认封面）
      const mid = s.albummid || s.albumMid || s.album?.mid;
      if (!mid) continue;
      if (!this.isSameSong(String((s as { name?: string }).name ?? (s as { title?: string }).title ?? ''), String(((s as { singer?: { name?: string }[] }).singer ?? []).map((x) => x.name).join('/')), title, artist)) continue;
      // 时长对不上就是别的版本（现场/翻唱/加长版），跳过
      const dur = Number((s as { interval?: number }).interval ?? 0);
      if (!this.sameDuration(dur, durationSec)) continue;
      const res = await fetch(`https://y.gtimg.cn/music/photo_new/T002R500x500M000${mid}.jpg`, {
        headers: { 'user-agent': UA, referer: 'https://y.qq.com/' },
        signal: AbortSignal.timeout(15_000),
      });
      if (res.ok) return new Uint8Array(await res.arrayBuffer());
    }
    return null;
  }

  private async fetchNeteaseCover(q: string, title: string, artist: string, durationSec?: number): Promise<Uint8Array | null> {
    const url = `https://music.163.com/api/search/get?s=${encodeURIComponent(q)}&type=1&limit=5`;
    const j = (await fetch(url, { headers: { 'user-agent': UA, referer: 'https://music.163.com/' }, signal: AbortSignal.timeout(8_000) }).then((r) => r.json())) as {
      result?: { songs?: { al?: { picUrl?: string } }[] };
    };
    for (const s of j.result?.songs ?? []) {
      const pic = s.al?.picUrl;
      if (!pic) continue;
      // 广告封面：专辑名/歌名里带公众号、QQ 群的条目直接跳过
      const label = String((s as { al?: { name?: string } }).al?.name ?? '') + String((s as { name?: string }).name ?? '');
      if (/公众号|QQ群|群号|微信号|加群/i.test(label)) continue;
      if (!this.isSameSong(String((s as { name?: string }).name ?? ''), String(((s as { artists?: { name?: string }[] }).artists ?? []).map((x) => x.name).join('/')), title, artist)) continue;
      const dur = Number((s as { duration?: number }).duration ?? 0) / 1000;
      if (!this.sameDuration(dur, durationSec)) continue;
      const res = await fetch(pic, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(15_000) });
      if (res.ok) return new Uint8Array(await res.arrayBuffer());
    }
    return null;
  }

  private async fetchCover(bvid: string, file: string): Promise<Uint8Array | null> {
    try {
      const info = await fetch(`https://api.bilibili.com/x/web-interface/view?bvid=${bvid}`, {
        headers: { 'user-agent': UA, referer: 'https://www.bilibili.com/' },
        signal: AbortSignal.timeout(10_000),
      }).then((r) => r.json()) as { code: number; data?: { pic?: string } };
      const pic = info.code === 0 ? info.data?.pic : undefined;
      if (!pic) throw new Error(`no cover (${info.code})`);
      // Bilibili image CDN supports resizing: 960 wide, jpg, big enough for the player's large cover
      const url = `${pic.replace(/^http:/, 'https:')}@960w_600h_1c.jpg`;
      const res = await fetch(url, { headers: { 'user-agent': UA, referer: 'https://www.bilibili.com/' }, signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`cover http ${res.status}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      await mkdir(this.dir, { recursive: true });
      await writeFile(file, bytes);
      return bytes;
    } catch {
      this.failedAt.set(bvid, Date.now());
      return null;
    }
  }
}
