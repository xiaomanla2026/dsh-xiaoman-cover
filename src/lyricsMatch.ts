/**
 * 2026-12-20：本地歌曲/原唱歌曲按歌名+歌手在线匹配歌词时用的纯函数（桌面迷你窗 -> /local-lyrics、/lyrics-match）。
 * 与 assets/sing/lyrics.py 的规则保持一致：制作名单过滤、影视后缀剥离、先剥后缀再拆「歌手 - 歌名」、歌手校验。
 */
export interface TimedLine { start: number; text: string }

/** 制作名单行（冒号前是职务/乐器/演唱信息）。带可选后缀：录音工程师 / 混音助理 / 人声编辑 / 配唱制作人 / 和音编写… + 英文 Produced by / Mixed by… */
const CREDIT_RE = /^\s*(?:(?:作词|作曲|编曲|制作人|制作|监制|出品人|出品|发行|混音|录混|录音|录音师|录音工程师|录音室|录音棚|混音师|混音助理|母带|母带工程师|母带制作|和声|和声编写|和音|和音编写|伴唱|合唱|重唱|领唱|童声|配唱|配唱制作人|人声|人声编辑|吉他|吉他手|贝斯|贝斯手|鼓|鼓手|键盘|钢琴|合成器|弦乐|弦乐编写|管弦乐|小提琴|中提琴|大提琴|小提琴独奏|大提琴独奏|笛|琵琶|古筝|二胡|唢呐|箫|演唱|原唱|翻唱|说唱|音乐总监|艺术总监|制作统筹|企划|宣传|总策划|总监制|词|曲|OP|SP|Rap|Vocoder)(?:工程师|助理|师|制作人|编写|监制|总监|编辑|统筹)?|Lyricist|Composer|Arranger|Producer|Produced\s+by|Mixed\s+by|Mastered\s+by|Mastering|Mixing|Written\s+by|Music\s+by|Lyrics?\s+by|Recorded\s+by|Recording|Studio|Vocals|Backing\s+Vocals|Chorus|Guitar|Bass|Drums|Keys|Strings|Program)\s*[:：]/i;

const ROLE_ONLY_RE = /^(?:作词|作曲|编曲|制作人|制作|监制|出品人|出品|发行|混音|录混|录音|录音师|录音室|录音棚|混音师|母带|母带工程师|母带制作|和声|和声编写|和音|和音编写|伴唱|合唱|重唱|领唱|童声|配唱|配唱制作人|人声|人声编辑|吉他|吉他手|贝斯|贝斯手|鼓|鼓手|键盘|钢琴|合成器|弦乐|弦乐编写|管弦乐|小提琴|中提琴|大提琴|笛|琵琶|古筝|二胡|唢呐|箫|演唱|原唱|翻唱|说唱|音乐总监|艺术总监|制作统筹|企划|宣传|总策划|总监制|词|曲|OP|SP|Rap|Vocoder|Producer|Arranger|Composer|Lyricist|Mixer|Mastering)(?:工程师|助理|师|制作人|编写|监制|总监|编辑|统筹)?$/i;

export function isCreditLine(words: string): boolean {
  const w = words || '';
  if (CREDIT_RE.test(w)) return true;
  // 多职务用 / 、 & 拼一起（编曲/制作人：某某）：冒号前每一段都必须是已知制作职务，避免误杀「你说：我爱你」
  const m = /^\s*([^:：]{1,80}?)\s*[:：]/.exec(w);
  if (!m) return false;
  const parts = m[1].split(/[\/／、,，&]/).map((x) => x.trim()).filter(Boolean);
  return parts.length > 0 && parts.every((p) => ROLE_ONLY_RE.test(p));
}

/** 影视/主题曲等后缀： 「 - 《醉玲珑》电视剧主题曲」 / 「（电视剧《…》片尾曲）」 */
const DESCRIPTOR_TAIL = /\s*[-－—–]\s*(?:《[^》]*》.*|[^-－—–]{0,40}(?:主题曲|插曲|片尾曲|片头曲|片尾|片头|推广曲|宣传曲|概念曲|人物曲|情感曲|定情曲|电视剧|电影|OST|原声).*)$/i;

export function stripDescriptor(title: string): string {
  const raw = (title || '').trim();
  if (!raw) return '';
  let s = raw.replace(DESCRIPTOR_TAIL, '').trim();
  s = s.replace(/\s*[（(【\[][^）)】\]]*[）)】\]]\s*$/, '').trim();
  return s || raw;
}

/** 歌词搜索/比对的歌名归一化：去括号注释、去影视后缀、去空白与首尾符号、小写。不剥任意「- 后面」以免误伤 A-Lin 之类。 */
export function lyrBare(v: string): string {
  // 整个歌名被书名号/括号包住（《玲珑》/【玲珑】）时去外壳保留里面的歌名；嵌在中间的括号注释（玲珑（电视剧版））丢掉
  const unwrapped = String(v || '').trim().replace(/^[《「『【\[（(]+(.+?)[》」』】\]）)]+$/, '$1');
  const s = stripDescriptor(unwrapped.replace(/[（(【\[《「『].*?[）)】\]》」』]/g, ''))
    .replace(/\s+/g, ' ').trim().replace(/^[-_~·\s]+|[-_~·\s]+$/g, '').toLowerCase();
  return s;
}

/**
 * 解析「歌手 - 歌名（- 影视后缀）」。顺序很重要：
 * 1) 先剥掉明确的影视/主题曲后缀（「玲珑 - 《醉玲珑》电视剧主题曲」→「玲珑」，不能把「玲珑」当歌手）；
 * 2) 优先带空格的 " - " 分隔（A-Lin - 给我一个理由忘记 → artist=A-Lin）；
 * 3) 无空格时取第一个不在 ASCII 字母/数字之间的连字符（张靓颖-玲珑 → 张靓颖 / 玲珑；A-Lin 不断开）。
 */
export function parseArtistTitle(raw: string): { title: string; artist: string } {
  let s = (raw || '').trim();
  if (!s) return { title: '', artist: '' };
  const stripped = s.replace(DESCRIPTOR_TAIL, '').trim();
  if (stripped) s = stripped;
  let m = /^(.{1,48}?)\s+[-－—–]\s+(.+)$/.exec(s);
  let artist = ''; let title = s;
  if (m) { artist = m[1].trim(); title = m[2].trim(); }
  else {
    for (let i = 1; i < s.length - 1; i++) {
      const ch = s[i];
      if (ch !== '-' && ch !== '－' && ch !== '—' && ch !== '–') continue;
      const a = s[i - 1], b = s[i + 1];
      if (ch === '-' && /[A-Za-z0-9]/.test(a) && /[A-Za-z0-9]/.test(b)) continue; // A-Lin / X-Men 这类词内连字符
      const left = s.slice(0, i).trim(), right = s.slice(i + 1).trim();
      if (left && right) { artist = left; title = right; break; }
    }
  }
  title = stripDescriptor(title);
  return { artist: artist.trim(), title: title.trim() };
}

/**
 * 解析带时间轴的 LRC。与 lyrics.py 的 parse_lrc 对齐：丢空行/制作名单/标题行（「歌名 - 歌手」这种），多时间戳展开，按时间排序。
 * want = 归一化后的目标歌名（可选；用于丢弃标题行，不传则仍按「含 ' - ' 且像歌名-歌手」的保守规则？这里只丢明确命中的标题行）。
 */
export function parseLrcLines(text: string, want = ''): TimedLine[] {
  const out: TimedLine[] = [];
  for (const raw of String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    const words = raw.replace(/\[[^\]]*\]/g, '').trim();
    if (!stamps.length || !words) continue;
    if (isCreditLine(words)) continue;
    if (want && words.includes(' - ') && lyrBare(words).includes(want)) continue;
    for (const m of stamps) {
      out.push({ start: Math.round((parseInt(m[1], 10) * 60 + parseFloat(m[2])) * 1000) / 1000, text: words });
    }
  }
  out.sort((a, b) => a.start - b.start);
  return out;
}

/**
 * 在线候选是否可以采用：歌名要匹配（有歌手时允许候选名带括号后缀，如「玲珑 (电视剧版)」；没歌手时只认归一化后完全同名，避免抓到别人的同名歌），
 * 歌手必须匹配（候选歌手为空视为不通过；歌手可只写其中一位，如「张靓颖 / 陈奕迅」）。跳过伴奏/纯音乐/翻唱版本。
 */
export function acceptLyricCandidate(candTitle: string, candArtists: string[], want: string, artist: string): boolean {
  if (!want) return false;
  const rawTitle = String(candTitle || '');
  if (/伴奏|纯音乐|instrumental|karaoke|off\s*vocal|翻唱|cover\s*版|钢琴版|吉他版|片段|试听|铃声/i.test(rawTitle)) return false;
  const nm = lyrBare(rawTitle);
  if (!nm) return false;
  const titleOk = artist ? (nm === want || (nm.includes(want) && want.length >= 2) || (want.includes(nm) && nm.length >= 2)) : nm === want;
  if (!titleOk) return false;
  if (!artist) return true;
  const a = artist.toLowerCase().trim();
  const names = (candArtists || []).map((x) => String(x || '').toLowerCase().trim()).filter(Boolean);
  if (!names.length) return false;
  return names.some((s) => s.includes(a) || a.includes(s));
}
