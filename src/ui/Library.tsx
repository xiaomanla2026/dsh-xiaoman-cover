/** Library: search, sorting, cover grid; a mini player bar at the bottom, click it to go back to now playing. */

import React, { useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { api, type BrowseList, type Hit, type SongSummary } from './api';
import { getEngine } from './engine';
import { Icon } from './icons';

type Sort = 'recent' | 'title';

const collator = new Intl.Collator('zh-Hans-CN', { sensitivity: 'base', numeric: true });

export function Library({ onOpenNow, heroImage }: { onOpenNow: () => void; heroImage: string | null }) {
  const engine = getEngine();
  const s = useSyncExternalStore(engine.subscribe, engine.getState);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('recent');
  const q = useDeferredValue(query.trim().toLowerCase());

  const shown = useMemo(() => {
    const list = q
      ? s.songs.filter((x) => `${x.title} ${x.artist} ${x.who}`.toLowerCase().includes(q))
      : s.songs.slice();
    if (sort === 'title') list.sort((a, b) => collator.compare(a.title, b.title));
    return list;
  }, [s.songs, q, sort]);

  const currentId = s.current?.id ?? s.queue[s.index];
  const [firstLoad, setFirstLoad] = useState(true);
  useEffect(() => { const t = setTimeout(() => setFirstLoad(false), 800); return () => clearTimeout(t); }, []);
  const [bili, setBili] = useState<{ q: string; hits: Hit[] | null; error?: string } | null>(null);
  const [tab, setTab] = useState<'mine' | 'bili'>('mine');
  const [picking, setPicking] = useState<Hit | null>(null);
  const [localOpen, setLocalOpen] = useState(false);
  const [probe, setProbe] = useState('');
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const el = e.target as Element | null;
      const cls = el ? String((el as Element).className || '').split(' ').slice(0, 2).join('.') : '';
      setProbe(`${el?.tagName ?? '?'}.${cls} @${Math.round(e.clientX)},${Math.round(e.clientY)}`);
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, []);
  const [localPath, setLocalPath] = useState('');
  const [localTitle, setLocalTitle] = useState('');
  const searchSeq = useRef(0);
  const [browse, setBrowse] = useState<BrowseList | null>(null);
  /** what the local-file panel is for: learn this song / just add the original / make a two-track cover */
  const [localMode, setLocalMode] = useState<'learn' | 'import' | 'two'>('learn');
  /** two-track cover: null = not picking, 'vocals' = waiting for the vocal track, 'inst' = waiting for the accompaniment */
  const [twoStep, setTwoStep] = useState<null | 'vocals' | 'inst'>(null);
  const [twoVocals, setTwoVocals] = useState('');
  const [twoBusy, setTwoBusy] = useState<{ id: string; label: string } | null>(null);
  const [browseJump, setBrowseJump] = useState('');
  /** open the picker: resume where we last were, otherwise the Music folder */
  const openBrowse = (path?: string) => {
    const last = (() => { try { return localStorage.getItem('sl-last-browse') ?? undefined; } catch { return undefined; } })();
    void api.browse(path ?? last).then((b) => {
      setBrowse(b);
      try { localStorage.setItem('sl-last-browse', b.dir); } catch { /* private mode */ }
    }).catch((err) => { window.alert((err as Error).message); });
  };
  const searchBili = async (text = query) => {
    const t = text.trim();
    if (!t) return;
    setTab('bili');
    if (bili?.q === t && bili.hits) return;
    const my = ++searchSeq.current;
    setBili({ q: t, hits: null });
    try {
      const hits = await api.search(t);
      if (my === searchSeq.current) setBili({ q: t, hits }); // don't let a slow old request overwrite the results for the new query
    } catch (err) {
      if (my === searchSeq.current) setBili({ q: t, hits: [], error: (err as Error).message });
    }
  };
  const play = (song: SongSummary) => {
    if (song.id === currentId) {
      onOpenNow();
      if (!s.playing) engine.toggle();
      return;
    }
    void engine.playSong(song.id, shown.map((x) => x.id));
    onOpenNow();
  };

  return (
    <div className="sl-library">
      <div className="sl-lib-scroll">
      <section className="sl-hero" style={heroImage ? { backgroundImage: `url(${heroImage})` } : undefined}>
        <div className="sl-hero-text">
          <div className="sl-hero-kicker"><Icon name="fish" size={16} /> 大肥鱼的唱片架</div>
          <div className="sl-hero-title">今天想听她唱什么？</div>
          <div className="sl-hero-sub">她已经学会了 {s.songs.length} 首歌</div>
          <div className="sl-hero-actions">
            <button className="sl-btn sl-btn-primary" onClick={() => { if (s.current) { if (!s.playing) engine.toggle(); onOpenNow(); } else if (shown[0]) play(shown[0]); }}>
              <Icon name="play" size={18} /> {s.current ? '继续播放' : '开始播放'}
            </button>
            <button className="sl-btn" onClick={() => {
              const pick = shown[Math.floor(Math.random() * shown.length)];
              if (!pick) return;
              if (!s.shuffle) engine.toggleShuffle();
              void engine.playSong(pick.id, shown.map((x) => x.id));
              onOpenNow();
            }}>
              <Icon name="shuffle" size={18} /> 随机播放
            </button>
          </div>
        </div>
      </section>
      {probe ? <div style={{ fontSize: 12, color: '#b91c1c', padding: '4px 8px' }}>最后点到：{probe}</div> : null}
      <header className="sl-lib-head">
        <div className="sl-lib-title">全部歌曲</div>
        <div className="sl-lib-tools">
          <button
            className="sl-btn sl-studio-btn"
            style={{ outline: '2px solid rgba(255,0,0,.85)' }}
            onPointerDown={(e) => { e.currentTarget.style.background = '#22c55e'; }}
            onPointerUp={(e) => { e.currentTarget.style.background = ''; }}
            onClick={() => engine.openStudio()} title="学歌设置：环境、她的声音、配方">
            <Icon name="gear" size={16} /> 学歌设置{s.learnMissing ? <span className="sl-badge" /> : null}
          </button>
          <button
            className="sl-btn sl-studio-btn"
            style={{ outline: '2px solid rgba(34,197,94,.85)' }}
            onPointerDown={(e) => { e.currentTarget.style.background = '#22c55e'; }}
            onPointerUp={(e) => { e.currentTarget.style.background = ''; }}
            onClick={() => { const next = !localOpen; setLocalOpen(next); if (next) openBrowse(); }} title="从电脑里挑音频：学唱、只加原曲、或者两轨换声">
            <Icon name="folder" size={16} /> 本地文件
          </button>
          <label className="sl-search">
            <Icon name="search" size={18} />
            <input value={query} onChange={(e) => { setQuery(e.target.value); setTab('mine'); }} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) void searchBili(); }} placeholder="找歌：她会唱的；回车去 B 站找" />
          </label>
          <div className="sl-seg" role="tablist">
            <button className={sort === 'recent' ? 'is-on' : ''} onClick={() => setSort('recent')}>最近学会</button>
            <button className={sort === 'title' ? 'is-on' : ''} onClick={() => setSort('title')}>按歌名</button>
          </div>
        </div>
      </header>

      {localOpen ? (
        <div className="sl-local">
          <div className="sl-local-modes" role="tablist">
            <button className={localMode === 'learn' ? 'is-on' : ''} onClick={() => setLocalMode('learn')}>学这首歌</button>
            <button className={localMode === 'import' ? 'is-on' : ''} onClick={() => setLocalMode('import')}>只加原曲</button>
            <button className={localMode === 'two' ? 'is-on' : ''} onClick={() => { setLocalMode('two'); setTwoStep('vocals'); }}>两轨换声</button>
          </div>
          <input value={localPath} onChange={(e) => setLocalPath(e.target.value)} placeholder="音频文件的完整路径，例如 F:\音乐\晴天.flac（wav / mp3 / flac / m4a）" />
          <input value={localTitle} onChange={(e) => setLocalTitle(e.target.value)} placeholder="歌名（可选，留空用文件名）" />
          <button className="sl-btn sl-btn-primary" disabled={!localPath.trim()} onClick={() => {
            const path = localPath.trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
            const base = path.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');
            // split the "artist - title" in the file name while we're at it: cards can show the artist, and cover search becomes accurate
            const m = /^(.{1,20}?)\s*[-–—]\s*(.{1,60})$/.exec(base);
            const title = localTitle.trim() || (m ? m[2].trim() : base);
            const artist = m ? m[1].trim() : '';
            void engine.learn({ file: path, title, artist });
            setLocalOpen(false);
            setLocalPath('');
            setLocalTitle('');
          }}>
            开始学
          </button>
          {browse ? (
            <div className="sl-browse">
              <div className="sl-browse-head">
                <input className="sl-browse-jump" value={browseJump} onChange={(e) => setBrowseJump(e.target.value)} placeholder="粘一个目录（如 F:\\YINYUE），回车跳过去" onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  const p2 = browseJump.trim();
                  if (!p2) return;
                  openBrowse(p2);
                  setBrowseJump('');
                }} />
                <button type="button" onClick={(e) => { e.stopPropagation(); void api.browse(browse.parent ?? '@drives').then((b) => { setBrowse(b); try { localStorage.setItem('sl-last-browse', b.dir); } catch { /* ignore */ } }).catch((err) => { window.alert((err as Error).message); }); }}>↑ 上一层</button>
                <button type="button" onClick={(e) => { e.stopPropagation(); setBrowse(null); setLocalOpen(false); setLocalMode('learn'); }}>关</button>
                <span className="sl-browse-dir" title={browse.dir || '我的电脑'}>
                  {localMode === 'two' && twoStep === 'vocals' ? '第一步：选人声轨' : localMode === 'two' && twoStep === 'inst' ? '第二步：选伴奏轨' : localMode === 'import' ? '点一首音频，直接加进歌库' : browse.dir || '我的电脑'}
                </span>
              </div>
              <div className="sl-browse-list">
                {browse.dirs.map((d) => (
                  <button type="button" key={d} className="sl-browse-item" onClick={() => { void api.browse(d).then(setBrowse).catch((err) => { window.alert((err as Error).message); }); }}>📁 {/^[A-Za-z]:\\?$/.test(d) ? d : d.replace(/^.*[\\/]/, '')}</button>
                ))}
                {browse.files.map((f) => (
                  <button type="button" key={f.path} className="sl-browse-item sl-browse-file" title={f.path} onClick={() => {
                    if (localMode === 'two' && twoStep === 'vocals') {
                      setTwoVocals(f.path);
                      setTwoStep('inst');
                      return;
                    }
                    if (localMode === 'two' && twoStep === 'inst') {
                      setTwoStep(null);
                      const title = f.name.replace(/\.[^.]+$/, '');
                      void api.twoTrack({ vocals: twoVocals, inst: f.path, title }).then(async ({ id }) => {
                        setBrowse(null);
                        setTwoBusy({ id, label: '排队中' });
                        setTwoVocals('');
                        // poll until done, then refresh the library
                        for (let i = 0; i < 3600; i++) {
                          await new Promise((r) => setTimeout(r, 2000));
                          const st = await api.twoTrackStatus(id).catch(() => null);
                          if (!st) continue;
                          if (st.state === 'done') { setTwoBusy(null); engine.refresh(); break; }
                          if (st.state === 'failed') { setTwoBusy(null); window.alert('两轨换声失败：' + (st.error ?? st.label ?? '')); break; }
                          setTwoBusy({ id, label: st.label ?? '换声中' });
                        }
                      }).catch((err) => { setTwoBusy(null); window.alert((err as Error).message); });
                      return;
                    }
                    if (localMode === 'import') {
                      // "+ 原曲": copy it in as an original track, no separation, no conversion
                      void api.songImport(f.path, f.name.replace(/\.[^.]+$/, '')).then(() => {
                        setLocalMode('learn');
                        setBrowse(null);
                        engine.refresh();
                      }).catch((err) => { window.alert((err as Error).message); });
                      return;
                    }
                    setLocalPath(f.path);
                    setLocalTitle((t) => t.trim() || f.name.replace(/\.[^.]+$/, ''));
                    setBrowse(null);
                  }}>🎵 {f.name}</button>
                ))}
                {!browse.dirs.length && !browse.files.length ? <span className="sl-browse-empty">这个目录里没有音频文件，也没有子目录</span> : null}
                {!browse.files.length && browse.dirs.length ? <span className="sl-browse-empty">这一层没有音频，点文件夹进去（歌通常在 F:\YINYUE 这类目录）</span> : null}
              </div>
            </div>
          ) : null}
          <span className="sl-local-hint">
            {localMode === 'learn' ? '断网也能学：分离、换声、听词都在本机跑。点「本地文件」挑音频，也可以粘贴路径。'
              : localMode === 'import' ? '「只加原曲」不处理：原样复制进歌库，点开直接听原唱（没显卡也能用）。'
              : localMode === 'two' ? '「两轨换声」：先选人声轨、再选伴奏轨，只换声和混音，不分离（没显卡也能用）。'
              : '断网也能学：分离、换声、听词都在本机跑。'}
          </span>
          {twoBusy ? <span className="sl-local-hint">两轨换声中：{twoBusy.label}（换完会自动出现在歌库）</span> : null}
        </div>
      ) : null}

      {s.error && !s.songs.length ? <div className="sl-empty">{s.error}</div> : null}
      {!s.error && !s.songs.length ? <div className="sl-empty">{firstLoad ? '正在读歌库…' : '歌库还是空的'}</div> : null}
      {q ? (
        <div className="sl-tabs">
          <button className={tab === 'mine' ? 'is-on' : ''} onClick={() => setTab('mine')}>她会唱的 <em>{shown.length}</em></button>
          <button className={tab === 'bili' ? 'is-on' : ''} onClick={() => void searchBili()}>B 站上的「{query.trim()}」{bili?.q === query.trim() && bili.hits ? <em>{bili.hits.length}</em> : null}</button>
        </div>
      ) : null}

      {q && tab === 'bili' && bili ? <BiliResults result={bili} onClose={() => setTab('mine')} onPick={setPicking} /> : (
        <>
          {q && !shown.length ? (
            <div className="sl-bili-bar">
              <span>她还不会唱「{query.trim()}」</span>
              <button className="sl-btn sl-btn-primary" onClick={() => void searchBili()}><Icon name="search" size={16} /> 去 B 站找来让她学</button>
            </div>
          ) : null}
          <div className="sl-grid">
            {shown.map((song) => (
              <Card
                key={song.id}
                song={song}
                active={song.id === currentId}
                playing={song.id === currentId && s.playing}
                onPlay={() => play(song)}
                onDelete={() => {
                  if (!window.confirm(`删掉《${song.title}》？学过的分轨、混音和修音记录会一起删。`)) return;
                  if (song.id === currentId) engine.stop();
                  void api.songDelete(song.id)
                    .then(() => engine.refresh())
                    .catch((err) => window.alert(String((err as Error)?.message || err)));
                }}
              />
            ))}
          </div>
        </>
      )}
      <div className="sl-lib-pad" />
      </div>
      <MiniBar onOpen={onOpenNow} />
      {picking ? <LearnConfirm hit={picking} onClose={() => setPicking(null)} /> : null}
    </div>
  );
}

/** Confirm the song title (needed for lyrics), then start learning */
function LearnConfirm({ hit, onClose }: { hit: Hit; onClose: () => void }) {
  const engine = getEngine();
  const [title, setTitle] = useState(hit.guess);
  const [artist, setArtist] = useState('');
  return (
    <div className="sl-modal" onClick={onClose}>
      <div className="sl-modal-card" onClick={(e) => e.stopPropagation()}>
        <img className="sl-modal-cover" src={api.imgUrl(hit.cover)} alt="" />
        <div className="sl-modal-title">让她学这首</div>
        <div className="sl-modal-sub">{hit.title} · {hit.up}</div>
        <label className="sl-field"><span>歌名</span><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="对歌词要用，写准一点" autoFocus /></label>
        <label className="sl-field"><span>歌手</span><input value={artist} onChange={(e) => setArtist(e.target.value)} placeholder="可以不填" /></label>
        <div className="sl-modal-actions">
          <button className="sl-btn" onClick={onClose}>算了</button>
          <button className="sl-btn sl-btn-primary" disabled={!title.trim()} onClick={() => { void engine.learn({ bvid: hit.bvid, page: hit.page, title: title.trim(), artist: artist.trim() }); onClose(); }}>
            开始学（学会了就唱给你听）
          </button>
        </div>
      </div>
    </div>
  );
}

/** A video found on Bilibili: clicking "learn this one" first confirms the song title (needed for lyrics), then starts learning */
function BiliResults({ result, onClose, onPick }: { result: { q: string; hits: Hit[] | null; error?: string }; onClose: () => void; onPick: (h: Hit) => void }) {
  const engine = getEngine();
  const s = useSyncExternalStore(engine.subscribe, engine.getState);
  const learned = new Set(s.songs.map((x) => x.id));
  const learning = new Set(s.jobs.filter((j) => j.state === 'queued' || j.state === 'running').map((j) => j.id));
  const fmt = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
  const views = (n: number) => (n >= 10000 ? `${(n / 10000).toFixed(n >= 100000 ? 0 : 1)}万` : String(n));
  return (
    <section className="sl-bili">
      <div className="sl-bili-head">
        <div className="sl-lib-title">B 站上的「{result.q}」</div>
        <button className="sl-ctl sl-small" onClick={onClose} title="收起"><Icon name="close" size={18} /></button>
      </div>
      {s.learnMissing ? <div className="sl-bili-warn">学歌还没设置好：{s.learnMissing}</div> : null}
      {result.hits === null ? <div className="sl-empty">在 B 站找……</div> : null}
      {result.error ? <div className="sl-empty">{result.error}</div> : null}
      {result.hits && !result.hits.length && !result.error ? <div className="sl-empty">B 站上也没搜到</div> : null}
      <div className="sl-grid">
        {(result.hits ?? []).map((h) => {
          const id = `${h.bvid}-p${h.page}`;
          const state = learned.has(id) ? 'learned' : learning.has(id) ? 'learning' : '';
          return (
            <div key={id} className="sl-card-item sl-hit">
              <div className="sl-card-cover">
                <img src={api.imgUrl(h.cover)} alt="" loading="lazy" />
                <span className="sl-card-tag">{fmt(h.durationSec)}{h.views ? ` · ${views(h.views)}播放` : ''}</span>
              </div>
              <div className="sl-card-title" title={h.title}>{h.title}</div>
              <div className="sl-card-sub">{h.up}</div>
              {state === 'learned'
                ? <button className="sl-btn sl-hit-btn" onClick={() => void engine.playSong(id)}><Icon name="play" size={15} /> 她会唱，听听</button>
                : state === 'learning'
                  ? <button className="sl-btn sl-hit-btn" disabled>正在学……</button>
                  : <button className="sl-btn sl-btn-primary sl-hit-btn" onClick={() => onPick(h)}><Icon name="note" size={15} /> 学这首</button>}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Card({ song, active, playing, onPlay, onDelete }: { song: SongSummary; active: boolean; playing: boolean; onPlay: () => void; onDelete: () => void }) {
  const [broken, setBroken] = useState(false);
  return (
    <button className={`sl-card-item ${active ? 'is-active' : ''}`} onClick={onPlay} title={`${song.title} — ${song.artist}`}>
      <div className="sl-card-cover">
        {broken
          ? <div className="sl-card-blank"><Icon name="note" size={30} /></div>
          : <img src={api.coverUrl(song.id)} alt="" loading="lazy" onError={() => setBroken(true)} />}
        <span className="sl-card-play">{playing ? <Eq /> : <Icon name="play" size={20} />}</span>
        {!song.hasLyrics ? <span className="sl-card-tag">无歌词</span> : null}
        <span className="sl-card-del" role="button" title="删掉这首歌" onClick={(e) => { e.stopPropagation(); e.preventDefault(); onDelete(); }}>×</span>
      </div>
      <div className="sl-card-title">{song.title}{song.kind === 'original' ? <span className="sl-card-orig">原唱</span> : null}</div>
      <div className="sl-card-sub">{song.artist || song.who || (song.kind === 'original' ? '原曲' : ' ')}</div>
    </button>
  );
}

function Eq() {
  return <span className="sl-eq"><i /><i /><i /></span>;
}

function MiniBar({ onOpen }: { onOpen: () => void }) {
  const engine = getEngine();
  const s = useSyncExternalStore(engine.subscribe, engine.getState);
  const [closed, setClosed] = useState(false);
  const cur = s.current;
  const id = cur?.id ?? null;
  // when she starts playing again (or switches songs), bring the collapsed bar back
  useEffect(() => {
    if (s.playing) setClosed(false);
  }, [s.playing, id]);
  if (!cur || closed) return null;
  return (
    <div className="sl-mini" onClick={onOpen}>
      <div className="sl-mini-row">
        <img className="sl-mini-cover" src={api.coverUrl(cur.id)} alt="" />
        <div className="sl-mini-text">
          <div className="sl-mini-title">{cur.title}</div>
          <div className="sl-mini-sub">{cur.artist}</div>
        </div>
        <button className="sl-ctl" onClick={(e) => { e.stopPropagation(); engine.step(-1); }} title="上一首"><Icon name="prev" /></button>
        <button className="sl-ctl sl-play sl-play-sm" onClick={(e) => { e.stopPropagation(); engine.toggle(); }} title={s.playing ? '暂停' : '播放'}>
          <Icon name={s.playing ? 'pause' : 'play'} />
        </button>
        <button className="sl-ctl" onClick={(e) => { e.stopPropagation(); engine.step(1); }} title="下一首"><Icon name="next" /></button>
        <button className="sl-ctl" onClick={(e) => { e.stopPropagation(); engine.stop(); }} title="停止（回到开头）"><Icon name="stop" size={16} /></button>
        <button className="sl-ctl sl-mini-x" onClick={(e) => { e.stopPropagation(); engine.stop(); setClosed(true); }} title="停止并收起这条"><Icon name="close" size={16} /></button>
      </div>
      <MiniSeek />
    </div>
  );
}

/** Progress on the mini bar: click to seek, press and drag to scrub (uses the browser's native range, more robust than hand-rolled pointer math) */
function MiniSeek() {
  const engine = getEngine();
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    let raf = 0;
    let dragging = false;
    const down = () => { dragging = true; setDrag(true); };
    const up = () => { dragging = false; setDrag(false); };
    const onInput = () => {
      const d = engine.state.duration || 0;
      if (d > 0) engine.seek((Number(el.value) / 1000) * d);
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('change', onInput);
    window.addEventListener('pointerup', up);
    const frame = () => {
      raf = requestAnimationFrame(frame);
      if (dragging) return;
      const d = engine.state.duration || 0;
      el.value = String(d > 0 ? Math.round(Math.min(1, engine.time / d) * 1000) : 0);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('change', onInput);
      window.removeEventListener('pointerup', up);
    };
  }, [engine]);
  return (
    <div className={`sl-mini-seek ${drag ? 'is-drag' : ''}`} onClick={(e) => e.stopPropagation()} title="点一下或按住拖动换进度">
      <input ref={input} className="sl-mini-range" type="range" min={0} max={1000} step={1} defaultValue={0} aria-label="进度" />
    </div>
  );
}
