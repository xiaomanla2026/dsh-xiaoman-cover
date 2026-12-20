import { spawn } from 'node:child_process';
import { join } from 'node:path';

/** YouTube 搜索一条：用 yt-dlp 的 ytsearch（不需要 API key），返回标题/时长/链接 */
export interface YtHit {
  id: string;
  title: string;
  duration?: number;
  url: string;
  thumbs?: string[];
}

function run(exe: string, args: string[], opts: { cwd?: string } = {}): Promise<{ code: number; out: string; err: string }> {
  return new Promise((resolve) => {
    const p = spawn(exe, args, { cwd: opts.cwd, windowsHide: true });
    let out = '';
    let err = '';
    p.stdout?.setEncoding('utf8');
    p.stderr?.setEncoding('utf8');
    p.stdout?.on('data', (d: string) => { out += d; });
    p.stderr?.on('data', (d: string) => { err += d; });
    p.on('close', (code) => resolve({ code: code ?? -1, out, err }));
    p.on('error', (e) => resolve({ code: -1, out: '', err: String(e.message) }));
  });
}

/** 搜 YouTube（ytsearchN:），ytdlp 指向学歌环境的 python -m yt_dlp */
export async function searchYoutube(python: string, query: string, n = 6): Promise<YtHit[]> {
  const r = await run(python, ['-m', 'yt_dlp', '--flat-playlist', '--dump-single-json', '--no-warnings', 'ytsearch' + n + ':' + query]);
  if (r.code !== 0) {
    const err = (r.err || '').slice(-400);
    if (/No module named '?yt_dlp'?/i.test(err)) throw new Error('学歌环境里没有 yt-dlp（YouTube 搜索组件）。打开设置 → 一键准备，它会补装；或先改用「B 站找」。');
    if (/URL open error|timed out|getaddrinfo|Name or service not known|Connection refused|Unable to download|proxy/i.test(err)) throw new Error('连不上 YouTube。国内网络访问 YouTube 需要代理：请先开代理再搜，或改用「B 站找」。');
    throw new Error('YouTube 搜索失败：' + err.slice(-200));
  }
  let j: { entries?: Array<Record<string, unknown>> };
  try { j = JSON.parse(r.out); } catch { throw new Error('YouTube 搜索结果解析失败（返回不是 JSON）'); }
  return (j.entries ?? []).map((e) => ({
    id: String(e.id ?? ''),
    title: String(e.title ?? ''),
    duration: typeof e.duration === 'number' ? e.duration : undefined,
    url: 'https://www.youtube.com/watch?v=' + String(e.id ?? ''),
    thumbs: Array.isArray(e.thumbnails) ? (e.thumbnails as Array<{ url?: string }>).map((t) => String(t.url ?? '')).filter(Boolean) : [],
  })).filter((h) => h.id);
}

/** 下一条 YouTube 音频到目标文件夹（wav 44.1k 立体声，交给后续链路） */
export async function downloadYoutube(python: string, id: string, outDir: string, name = 'source'): Promise<string> {
  // only a video id; reject playlist/URL suffixes (&list=...) that would download a whole playlist
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(id)) throw new Error('YouTube 视频 id 不对');
  const out = join(outDir, name + '.%(ext)s');
  const r = await run(python, [
    '-m', 'yt_dlp', '--no-warnings', '-f', 'bestaudio/best',
    '-x', '--audio-format', 'wav', '--audio-quality', '0',
    '--postprocessor-args', '-ar 44100 -ac 2',
    '-o', out, 'https://www.youtube.com/watch?v=' + id,
  ]);
  if (r.code !== 0) throw new Error('YouTube 下载失败：' + (r.err || '').slice(-300));
  return join(outDir, name + '.wav');
}
