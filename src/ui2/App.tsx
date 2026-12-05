/**
 * 新框架入口（ui2）：歌库 ⇄ 播放页两页，共用一个背景场景图（库页模糊、播放页清晰）。
 * 不依赖旧 ui/ 的 App、样式或组件；只复用 engine（播放状态）和 api（后端接口）。
 */
import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { api } from '../core/api';
import { getEngine } from '../core/engine';
import { CSS } from './style';
import { useTheme, type Theme } from './theme';
import { Library } from './Library';
import { NowPlaying } from './NowPlaying';
import { MiniBar } from './MiniBar';
import { LearnSheet, type LearnTab } from './Learn';
import { StudioSheet } from './Studio';
import { TrainSheet } from './TrainSheet';
import { EditSheet } from './Edit';

function Toast() {
  const engine = getEngine();
  const s = useSyncExternalStore(engine.subscribe, engine.getState);
  if (!s.toast) return null;
  return <div className="xm-toast">{s.toast.text}</div>;
}

/** 匿名安装统计：只问一次；说明发的是什么、为什么发，由用户自己点。 */
function ConsentCard({ onAnswer }: { onAnswer: (yes: boolean) => void }) {
  return (
    <div className="xm-tour" role="dialog" aria-modal="true">
      <div className="xm-tour-card">
        <div className="xm-tour-h">帮小满数一下，有多少人真的在用它</div>
        <p className="xm-tour-lead">
          这个插件做了挺久。npm 上的「下载次数」分不出真人和镜像——机器人会把整个包拉一遍，看着像几千人，也可能一个真人都没有。所以我只能笨办法问一句。
        </p>
        <div className="xm-tour-sec">发的是什么</div>
        <p className="xm-tour-p">只给一个计数器加一，就一次。不带机器码、路径、账号、版本、时间，也不记 IP；服务器那边只知道「多了一次」，不知道是谁。</p>
        <div className="xm-tour-sec">不想发完全可以</div>
        <p className="xm-tour-p">点「不用了」就永远不再问，也不会发出任何请求，功能一点不受影响。</p>
        <button className="xm-tour-ok" onClick={() => onAnswer(true)}>好，发这一次（谢谢你）</button>
        <button className="xm-tour-ok" style={{ background: 'transparent', color: 'inherit', marginTop: 8 }} onClick={() => onAnswer(false)}>不用了，别打扰</button>
        <div className="xm-tour-foot">只在你第一次打开时问一次。谢谢你看完这段话。</div>
      </div>
    </div>
  )
}

/** 第一次安装后的引导：三步、为什么按预设走、最容易踩的坑。只在第一次出现。 */
function TourCard({ onClose }: { onClose: () => void }) {
  return (
    <div className="xm-tour" role="dialog" aria-modal="true">
      <div className="xm-tour-card">
        <div className="xm-tour-h">第一次用，先看这几条</div>
        <p className="xm-tour-lead">按预设走最省事。下面这些默认值就是调好的，先跑通，再折腾参数。</p>

        <div className="xm-tour-sec">三步跑起来</div>
        <ol className="xm-tour-list">
          <li>「学歌设置 → 一键准备」装环境和模型，几百 MB 到几十 GB，慢慢下，别关窗口。</li>
          <li>「+ 学一首」，给歌名或本地文件，等它学，一首大约 7–10 分钟。</li>
          <li>学会了在歌库点开就听；要调哪里，播放页右上角有「修音」。</li>
        </ol>

        <div className="xm-tour-sec">为什么建议按预设</div>
        <p className="xm-tour-p">「推荐」配方是：Logic 六轨分离 → 拆主唱 → 去混响 → Qwen3 听词对时 → DDSP-SVC 换声（50 步、60 秒一段）。链路改一处就要整首重学，第一次先别动。</p>

        <div className="xm-tour-sec">它都能干什么</div>
        <ul className="xm-tour-list">
          <li><b>歌库</b>：已经会唱的直接点开听，放的就是她的版本，有歌词。</li>
          <li><b>学新歌</b>：给 B 站链接/BV 号，或本地音频文件（flac 最好）。</li>
          <li><b>修音</b>：某句哑了、跑调、高音破，播放页「修音」里按段改，改坏了能撤销。</li>
          <li><b>模型货架</b>：不用全下，「一键准备」只装当前配方要用的那几个。</li>
          <li><b>QQ 群点歌</b>：宿主 QQ 插件装好、群号配好之后，群里 @ 她说「唱 XX」就会按段发语音。</li>
        </ul>

        <div className="xm-tour-sec">最容易踩的坑</div>
        <ul className="xm-tour-list">
          <li><b>显存</b>：换声会占显存，跟 ComfyUI、生图、别的 AI 同时开容易抢，抢不过就失败退回原唱。学歌时把别的 AI 先关掉。</li>
          <li><b>别中途重启或关机</b>：学歌时重启 DSH 或断电，回来这条任务会是「上次没跑完」，<b>不会自动续跑</b>——这是有意的：以前某个模型崩溃后会自己重跑，反复几轮把 Windows 卡死，那个问题已经修好，那个模型也从货架下掉了。点一次「重学」重来就行，歌不会坏。</li>
          <li><b>纯 CPU / 核显也能跑</b>：不用独显，但会吃满 CPU 和内存，速度慢很多，训练音色基本跑不动。</li>
          <li><b>长歌</b>：默认只学 10 分钟以内的，设置里能改。</li>
          <li><b>数据在</b> <code>~/.dsh/dsh-xiaoman-cover</code>：歌、模型、引擎都在这。卸载插件不会删，想彻底清干净要手动删这个目录；备份就整个拷走。</li>
          <li><b>换声桥</b>由插件自己拉起，不用手动开；万一报「换声桥不可用」，重启一次 DSH 再学。</li>
          <li><b>下载慢</b>：模型默认走国内镜像（ModelScope）；还是慢就在设置里换一个镜像地址。</li>
          <li><b>删歌</b>：歌库里删只删这个歌库的副本，不动你电脑上的原文件。</li>
          <li><b>断网</b>：学本地文件可以完全离线；从 B 站学、找歌词、对时间要联网。</li>
          <li><b>连着点几首</b>：会排队一首首学，不用等它。</li>
        </ul>

        <div className="xm-tour-sec">关于使用和再分发</div>
        <p className="xm-tour-p">模型和代码取自开源项目，这个插件免费提供：可以免费下载、使用、修改、再分发；<b>不允许打包成收费软件出售</b>（换皮、套壳、做成付费安装包都算）。转载或二次分发，请标明 <code>https://github.com/xiaomanla2026/dsh-xiaoman-cover</code>。</p>

        <button className="xm-tour-ok" onClick={onClose}>知道了，按预设开始</button>
        <div className="xm-tour-foot">这些只在第一次出现，不再打扰。</div>
      </div>
    </div>
  );
}

export function App2() {
  const engine = getEngine();
  const s = useSyncExternalStore(engine.subscribe, engine.getState);
  const [theme, pref, cycle] = useTheme();
  // 默认进歌库：点开插件先看到自己的歌，而不是上次那首的播放页
  // 记住上次停在哪个页面：切会话/重开回来还是那页，不强行回到歌库
  const [view, setView] = useState<'library' | 'now'>(() => {
    try { return localStorage.getItem('dsh-xiaoman-cover.view') === 'now' ? 'now' : 'library'; } catch { return 'library'; }
  });
  useEffect(() => {
    try { localStorage.setItem('dsh-xiaoman-cover.view', view); } catch { /* 存不了就按歌库 */ }
  }, [view]);
  const [learnOpen, setLearnOpen] = useState<LearnTab | null>(null);
  // 关掉插件时设置页开着的话，下次打开还回到设置页；没开过就按歌库来
  const [studioOpen, setStudioOpen] = useState(() => {
    try { return localStorage.getItem('dsh-xiaoman-cover.studio') === '1'; } catch { return false; }
  });
  // 训练音色模型单独一页（不进设置里找）；切会话回来也保持开着
  const [trainOpen, setTrainOpen] = useState(() => {
    try { return localStorage.getItem('dsh-xiaoman-cover.train') === '1'; } catch { return false; }
  });
  const [editId, setEditId] = useState<string | null>(null);
  const [bg, setBg] = useState<string | null>(null);
  const [tour, setTour] = useState(false);
  const [needSetup, setNeedSetup] = useState(false);
  const [tourChecked, setTourChecked] = useState(false);
  const [askTelemetry, setAskTelemetry] = useState(false);

  useEffect(() => {
    try { localStorage.setItem('dsh-xiaoman-cover.studio', studioOpen ? '1' : '0'); } catch { /* 存不了就每次按歌库来 */ }
  }, [studioOpen]);
  useEffect(() => {
    try { localStorage.setItem('dsh-xiaoman-cover.train', trainOpen ? '1' : '0'); } catch { /* 同上 */ }
  }, [trainOpen]);

  useEffect(() => { void engine.refresh(); engine.startJobs(); }, [engine]);

  // 第一次安装：读一次设置里的 tourSeen，没看过就弹引导；看过之后永不再弹
  useEffect(() => {
    fetch('/api/dsh-xiaoman-cover/studio')
      .then((r) => r.json())
      .then((r) => {
        if (!r) return;
        if (r.ready === false) setNeedSetup(true);
        if (r.tourSeen === false) setTour(true);
        else if (r.ready === false) setStudioOpen(true);
      })
      .catch(() => {})
      .finally(() => setTourChecked(true));
  }, []);

  // 匿名安装统计：引导卡先弹，关掉之后才问；问过一次就不再问
  useEffect(() => {
    if (!tourChecked || tour) return;
    fetch('/api/dsh-xiaoman-cover/telemetry')
      .then((r) => r.json())
      .then((r) => { if (r?.telemetry && r.telemetry.asked !== true) setAskTelemetry(true); })
      .catch(() => {});
  }, [tourChecked, tour]);

  const answerTelemetry = (yes: boolean) => {
    setAskTelemetry(false);
    void fetch('/api/dsh-xiaoman-cover/telemetry', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ enabled: yes, asked: true }) }).catch(() => {});
  };

  useEffect(() => {
    setBg(api.assetUrl(theme === 'night' ? 'bg-night.webp' : 'bg-day.webp') + '&v=20261203d');
  }, [theme]);

  useEffect(() => {
    // 不再自动跳播放页：歌库点歌时 Library 自己会切过去
  }, [s.current?.id, s.playing]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      if (e.code === 'Space') { e.preventDefault(); engine.toggle(); }
      else if (e.code === 'ArrowRight' && view === 'now') engine.seek(engine.time + 5);
      else if (e.code === 'ArrowLeft' && view === 'now') engine.seek(engine.time - 5);
      else if (e.code === 'Escape' && view === 'now') setView('library');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [engine, view]);

  return (
    <div className={`xm-root xm-view-${view} xm-${theme === 'night' ? 'night' : 'day'}`}>
      <style data-ui="dsh-xiaoman-cover/ui2">{CSS}</style>
      <div className="xm-bg" aria-hidden style={bg ? { backgroundImage: `url(${bg})` } : undefined} />
      <div className="xm-views">
        <div className="xm-pane xm-pane-lib" aria-hidden={view !== 'library'}>
          <Library heroImage={bg} onOpenNow={() => setView('now')} onOpenLearn={(t) => setLearnOpen(t)} onOpenStudio={() => { setTrainOpen(false); setStudioOpen(true); }} onOpenTrain={() => { setStudioOpen(false); setTrainOpen(true); }} />
        </div>
        <div className="xm-pane xm-pane-now" aria-hidden={view !== 'now'}>
          <NowPlaying onBack={() => setView('library')} theme={theme} pref={pref} onTheme={cycle} onEdit={(id) => setEditId(id)} />
        </div>
      </div>
      {view === 'library' ? <MiniBar onOpen={() => setView('now')} /> : null}
      {learnOpen ? <LearnSheet initialTab={learnOpen} onClose={() => setLearnOpen(null)} /> : null}
      {studioOpen ? <StudioSheet focus={null} onClose={() => setStudioOpen(false)} /> : null}
      {trainOpen ? <TrainSheet onClose={() => setTrainOpen(false)} /> : null}
      {editId ? <EditSheet id={editId} onClose={() => setEditId(null)} /> : null}
      <Toast />
      {askTelemetry ? <ConsentCard onAnswer={answerTelemetry} /> : null}
      {tour ? <TourCard onClose={() => { setTour(false); void fetch('/api/dsh-xiaoman-cover/tour', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }); if (needSetup) setStudioOpen(true); }} /> : null}
    </div>
  );
}
