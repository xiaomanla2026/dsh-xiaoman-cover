/**
 * Learn settings (the drawer opened by "learn settings" in the top-right of the library page).
 * By default you only see one thing: whether it is ready. If not, one big "one-click prepare" button fills in whatever is missing, no choices needed.
 * The only thing the user must provide is her voice model (a .pt trained with DDSP-SVC 6.3): just drag it in.
 * Recipes and the model shelf are tucked under "advanced" for people who like to tinker.
 */

declare const __SING_VERSION__: string;

import React, { useEffect, useRef, useState } from 'react';
import { getEngine } from './engine';
import { Icon } from './icons';

const BASE = '/api/dsh-xiaoman-sing';
const post = (p: string, body: unknown) => fetch(`${BASE}/${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());

interface StudioState {
  mode: 'recipe' | 'manual';
  ready: boolean;
  needs: Array<{ kind: string; id?: string; name: string; bytes?: number }>;
  preparing: boolean;
  prepareError: string | null;
  env: { ready: boolean; steps: Array<{ id: string; name: string; state: string; detail?: string; sec?: number }>; gpu: { name: string; memoryMB: number; vendor?: 'nvidia' | 'amd' } | null };
  recipe: { id: string; name: string; use: Record<string, unknown> };
  recipes: Array<{ id: string; name: string; note: string }>;
  steps: Array<{ id: string; name: string; optional?: boolean; patch?: boolean; why?: string }>;
  models: Array<{ id: string; step: string; name: string; note: string; license: string; installed: boolean; bytes: number; downloading?: { done: number; total: number }; error?: string }>;
  voices: Array<{ id: string; name: string; index?: string }>;
  voice: string | null;
  mirror: boolean;
  /** Local toolchain paths (keys same as ToolPaths) */
  paths: Record<string, string>;
}

const gb = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`);

interface TrainJob { id: string; name: string; dataset: string; state: string; label: string; tail: string[]; dir: string; startedAt: number; reason?: string }

const TRAIN_STATE: Record<string, string> = { queued: '排队', preparing: '准备数据', training: '训练中', done: '完成', failed: '失败' };

function TrainCard() {
  const [open, setOpen] = useState(false);
  const [jobs, setJobs] = useState<TrainJob[]>([]);
  const [dir, setDir] = useState('');
  const [name, setName] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [starting, setStarting] = useState(false);
  const timer = useRef(0);
  const load = () => fetch(`${BASE}/train`).then((r) => r.json()).then((r) => {
    if (r.ok) { setJobs(r.jobs ?? []); setErr(''); } else setErr('训练状态读不到');
  }).catch(() => setErr('训练状态读不到'));
  useEffect(() => {
    void load();
    const tick = () => { void load(); timer.current = window.setTimeout(tick, jobs.length ? 2000 : 5000); };
    timer.current = window.setTimeout(tick, 2000);
    return () => clearTimeout(timer.current);
  }, [jobs.length]);
  const start = async () => {
    if (starting) return;
    if (!dir.trim()) { setMsg('先填干声 wav 的目录'); return; }
    setStarting(true);
    setMsg('开始中……');
    try {
      const r = await post('train-start', { datasetDir: dir.trim(), name: name.trim() || undefined });
      setMsg(r.ok ? `开始了：${r.job.name}（后台跑，进度下面看）` : `没开始：${r.error}`);
      void load();
    } finally {
      setStarting(false);
    }
  };
  const j = jobs[jobs.length - 1];
  const stateText = j ? (TRAIN_STATE[j.state] ?? j.state) : '';
  return (
    <section className="sl-studio-card">
      <div className="sl-studio-h sl-train-head" onClick={() => setOpen((v) => !v)}>
        <span>训练音色模型{j ? ` · ${stateText}` : ''}</span>
        <span className="sl-studio-sub" style={{ margin: 0 }}>{open ? '收起' : '展开'}</span>
      </div>
      {open ? (
        <>
      <div className="sl-studio-sub">给她一段干净的干声（清唱、朗读，至少 3 个 wav），用官方 DDSP-SVC 6.3 在这台电脑上训。要显卡：N 卡、A 卡都能跑；没独立显卡不建议训（要几个小时）。</div>
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <input value={dir} onChange={(e) => setDir(e.target.value)} placeholder="干声 wav 目录（绝对路径）" style={{ flex: 1, padding: '7px 10px', borderRadius: 8, border: '1px solid var(--sl-line, rgba(128,128,128,.3))', background: 'transparent', color: 'inherit' }} />
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="模型名（可选）" style={{ flex: 1, padding: '7px 10px', borderRadius: 8, border: '1px solid var(--sl-line, rgba(128,128,128,.3))', background: 'transparent', color: 'inherit' }} />
        <button className="sl-btn" disabled={starting} onClick={() => void start()}>{starting ? '提交中…' : '开始训练'}</button>
      </div>
      {msg ? <div className="sl-studio-sub" style={{ marginTop: 8 }}>{msg}</div> : null}
      {err ? <div className="sl-studio-err" style={{ marginTop: 8 }}>{err}</div> : null}
      {j ? (
        <div style={{ marginTop: 10 }}>
          <div className="sl-studio-sub">{j.name}：{stateText} · {j.label}{j.reason ? `（${j.reason}）` : ''}</div>
          {j.tail.length ? <pre style={{ fontSize: 11, opacity: 0.72, whiteSpace: 'pre-wrap', maxHeight: 140, overflow: 'auto', margin: '6px 0 0' }}>{j.tail.slice(-5).join('\n')}</pre> : null}
        </div>
      ) : null}
        </>
      ) : null}
    </section>
  );
}

export function StudioPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [s, setS] = useState<StudioState | null>(null);
  const [advanced, setAdvanced] = useState(false);
  const [msg, setMsg] = useState('');
  const [showSteps, setShowSteps] = useState(false);
  const [loadErr, setLoadErr] = useState('');
  const [prepBusy, setPrepBusy] = useState(false);
  const timer = useRef(0);

  const load = async () => {
    try {
      const r = await fetch(`${BASE}/studio`).then((x) => x.json());
      if (r.ok) { setS(r); setLoadErr(''); } else setLoadErr('读不到设置（插件接口报错），点「重新检查环境」再试一次');
    } catch { setLoadErr('读不到设置（连不上插件接口），等一下会自动重试'); }
  };
  useEffect(() => {
    if (!open) return;
    void load();
    const tick = () => { void load(); timer.current = window.setTimeout(tick, s?.preparing ? 1000 : 2500); };
    timer.current = window.setTimeout(tick, 1000);
    return () => clearTimeout(timer.current);
  }, [open, s?.preparing]);

  useEffect(() => {
    if (s && s.ready && !s.preparing) setShowSteps(false);
  }, [s?.ready, s?.preparing]);

  if (!open) return null;
  const downloading = s?.models.filter((m) => m.downloading) ?? [];
  const needBytes = (s?.needs ?? []).reduce((sum, n) => sum + (n.bytes ?? 0), 0);

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    const pth = [...files].find((f) => /\.(pth|pt)$/i.test(f.name));
    const idx = [...files].find((f) => /\.index$/i.test(f.name));
    if (!pth) { setMsg('要一个声音模型文件：DDSP-SVC 6.3 练出来的 .pt'); return; }
    setMsg(`正在导入 ${pth.name}……`);
    const up = (f: File, kind: string, id?: string) => fetch(`${BASE}/voice?kind=${kind}&name=${encodeURIComponent(f.name)}${id ? `&id=${id}` : ''}`, { method: 'POST', body: f }).then((r) => r.json());
    const a = await up(pth, 'model');
    if (!a.ok) { setMsg(`导入失败：${a.error}`); return; }
    if (idx) await up(idx, 'index', a.id);
    setMsg(`导入好了：${pth.name.replace(/\.(pth|pt)$/i, '')}`);
    void load();
  };

  return (
    <div className="sl-modal sl-studio-wrap" onClick={onClose}>
      <div className="sl-studio" onClick={(e) => e.stopPropagation()}>
        <div className="sl-studio-head">
          <div>
            <div className="sl-studio-title">学歌设置 <span className="sl-studio-ver">v{__SING_VERSION__}</span></div>
            <div className="sl-studio-sub">{s ? (s.mode === 'manual' ? '用的是你自己的学歌环境（手动模式）' : s.ready ? '一切就绪，可以学歌了' : '还差几样，一键补上') : '……'}</div>
          </div>
          <button className="sl-ctl sl-small" onClick={onClose} title="关上"><Icon name="close" size={18} /></button>
        </div>

        {loadErr ? <div className="sl-warn is-soft">{loadErr}</div> : null}

        {s && !s.ready && s.env.gpu === null ? (
          <div className="sl-warn">没检测到独立显卡（NVIDIA / AMD）：学歌和训音色很慢（分离一首要几小时），不推荐。轻量用法现在就能用：歌库里「+ 原曲」直接听，「两轨换声」自己给人声和伴奏、只换声——这两个不依赖显卡。</div>
        ) : s && !s.ready && s.env.gpu?.vendor === 'amd' ? (
          <div className="sl-warn is-soft">检测到 AMD 显卡：一键准备会自动装 ROCm 版 torch（2.10+rocm7.13），分离、修音、训练都能用上显卡。别自己升到 2.11+，跑 MSST 会报错。</div>
        ) : null}

        {s && s.mode === 'recipe' ? (
          <>
              {!s.ready ? (
              <section className="sl-studio-card sl-studio-main">
                <div className="sl-studio-need">
                  {s.needs.length ? s.needs.map((n) => <div key={n.kind + (n.id ?? '')} className="sl-need"><span className={`sl-dot is-${n.kind}`} />{n.name}{n.bytes ? <em>{gb(n.bytes)}</em> : null}</div>) : <div className="sl-need">该有的都有，可以学歌了</div>}
                </div>
                <button className={`sl-btn ${s.ready ? '' : 'sl-btn-primary'} sl-big`} disabled={s.preparing || prepBusy} onClick={() => {
                  if (prepBusy) return;
                  setPrepBusy(true);
                  setShowSteps(true);
                  void post('prepare', {}).then(() => setTimeout(load, 500));
                  setTimeout(() => setPrepBusy(false), 3000);
                }}>
                  {s.preparing ? '正在准备……（可以关掉这里，后台继续）' : `一键准备（约 ${gb(needBytes)}，装在插件自己的目录里）`}
                </button>
                {s.prepareError ? <div className="sl-studio-err">没装成：{s.prepareError}。网络不好时再点一次会接着装。</div> : null}
                {s.preparing || showSteps ? (
                  <div className="sl-steps">
                    {s.env.steps.map((x) => (
                      <div key={x.id} className={`sl-step is-${x.state}`}>
                        <span className="sl-step-dot" />{x.name}
                        {x.detail ? <span className="sl-step-detail">{x.detail}</span> : null}
                      </div>
                    ))}
                    {downloading.map((m) => (
                      <div key={m.id} className="sl-step is-running">
                        <span className="sl-step-dot" />下载 {m.name}
                        <span className="sl-step-detail">{gb(m.downloading!.done)} / {gb(m.downloading!.total)}</span>
                        <div className="sl-job-bar"><i style={{ width: `${(m.downloading!.done / Math.max(1, m.downloading!.total)) * 100}%` }} /></div>
                      </div>
                    ))}
                  </div>
                ) : null}
                {!s.mirror && s.needs.some((n) => n.kind === 'model') ? <div className="sl-studio-hint">国内模型镜像还没配置：部分模型要从 Hugging Face 下，国内网络可能下不动。已经有这些模型的话，可以在「高级 → 从电脑里已有的文件导入」。</div> : null}
              </section>
              ) : null}

            <section className="sl-studio-card">
              <div className="sl-studio-h">她的声音</div>
              {s.voices.length ? (
                <div className="sl-voices">
                  {s.voices.map((v) => (
                    <button key={v.id} className={`sl-voice ${v.id === s.voice ? 'is-on' : ''}`} onClick={() => { void post('voice-use', { id: v.id }).then(load); }}>
                      <Icon name="fish" size={16} /> {v.name}
                    </button>
                  ))}
                </div>
              ) : <div className="sl-studio-sub">学歌要一个声音模型：用下面的「训练音色模型」练一个 DDSP-SVC 6.3 的 .pt。</div>}
              <label className="sl-drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void upload(e.dataTransfer.files); }}>
                <input type="file" multiple accept=".pth,.pt,.index" onChange={(e) => void upload(e.target.files)} />
                把 .pt 拖到这里，或者点这里选文件
              </label>
              {msg ? <div className="sl-studio-sub">{msg}</div> : null}
            </section>

            <TrainCard />

            <button className="sl-adv-toggle" onClick={() => setAdvanced((v) => !v)}>{advanced ? '收起高级设置' : '高级设置：配方、模型货架'}</button>
            {advanced ? <Advanced s={s} reload={load} /> : null}
          </>
        ) : null}
      </div>
    </div>
  );
}

function Advanced({ s, reload }: { s: StudioState; reload: () => void }) {
  const [dir, setDir] = useState('');
  const [note, setNote] = useState('');
  const [addId, setAddId] = useState('');
  const use = s.recipe.use as Record<string, unknown>;
  const setCustom = (patch: Record<string, unknown>) => void post('recipe', { id: 'custom', custom: { ...use, ...patch } }).then(reload);

  /** Step library: matches assets/steps.json. The "fetch audio" (download) step in catalog is this load step here; keep only one. */
  const lib: Array<{ id: string; name: string; required?: boolean }> = [
    { id: 'load', name: '取音频', required: true },
    { id: 'separate', name: '分离人声', required: true },
    { id: 'karaoke', name: '拆主唱' },
    { id: 'dereverb', name: '去混响' },
    { id: 'lyrics', name: '对歌词' },
    { id: 'pitch', name: '修音高' },
    { id: 'key', name: '定调' },
    { id: 'convert', name: '换成她的声音', required: true },
    { id: 'analyze', name: '段落分析' },
    { id: 'mix', name: '混音', required: true },
  ];
  /** Current chain: use the saved one if customized, otherwise derive it from the recipe toggles (same as the backend's chainOf) */
  const chain = (use.steps as Array<{ id: string }> | undefined)?.length
    ? (use.steps as Array<{ id: string }>).map((x) => x.id)
    : ['load', 'separate', ...(use.karaoke ? ['karaoke'] : []), ...(use.dereverb ? ['dereverb'] : []), ...(use.pitch ? ['pitch'] : []), 'key', 'convert', 'analyze', 'mix', 'lyrics']; // lyrics go last: once mixed, the result is complete
  /** Save chain: for newly added steps whose method is not chosen in the recipe yet, pick one automatically (prefer already downloaded) */
  const saveChain = (ids: string[]) => {
    const patch: Record<string, unknown> = { steps: ids.map((id) => ({ id })) };
    for (const id of ['karaoke', 'dereverb']) {
      if (ids.includes(id) && !use[id]) {
        const m = s.models.find((x) => x.step === id && x.installed) ?? s.models.find((x) => x.step === id);
        if (m) patch[id] = m.id;
      }
    }
    if (ids.includes('pitch') && !use.pitch) patch.pitch = true;
    setCustom(patch);
  };
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= chain.length) return;
    const next = [...chain];
    [next[i], next[j]] = [next[j], next[i]];
    saveChain(next);
  };
  /** Change a step's method: turning it off also removes it from the chain, turning it on inserts it back before mixing — avoids the "in chain but not chosen in recipe" mismatch */
  const applyStep = (id: string, value: unknown) => {
    const patch: Record<string, unknown> = { [id]: value };
    const on = !!value;
    if (!on && chain.includes(id)) patch.steps = chain.filter((x) => x !== id).map((x) => ({ id: x }));
    if (on && !chain.includes(id)) {
      const at = chain.indexOf('mix');
      const next = [...chain];
      next.splice(at < 0 ? next.length : at, 0, id);
      patch.steps = next.map((x) => ({ id: x }));
    }
    setCustom(patch);
  };
  const candidates = lib.filter((d) => !chain.includes(d.id));
  return (
    <>
      <button className="sl-adv-toggle" style={{ display: 'block', margin: '0 0 10px' }} onClick={() => { void post('prepare', {}); setTimeout(reload, 800); }}>重新检查环境（一键准备）</button>
      <section className="sl-studio-card">
        <div className="sl-studio-h">配方</div>
        <div className="sl-seg sl-recipes">
          {s.recipes.map((r) => <button key={r.id} className={s.recipe.id === r.id ? 'is-on' : ''} onClick={() => void post('recipe', { id: r.id }).then(reload)} title={r.note}>{r.name}</button>)}
          <button className={s.recipe.id === 'custom' ? 'is-on' : ''} onClick={() => setCustom({})}>自定义</button>
        </div>
        <div className="sl-studio-sub">{s.recipes.find((r) => r.id === s.recipe.id)?.note ?? '每一步自己选。'}</div>
        <div className="sl-chain">
          {chain.map((id, i) => {
            const def = lib.find((x) => x.id === id) ?? { id, name: id };
            const options = s.models.filter((m) => m.step === id);
            const val = use[id];
            return (
              <div key={id} className="sl-link">
                <span className="sl-link-n">{i + 1}</span>
                <span className="sl-link-name">{def.name}</span>
                <span className="sl-link-ctl">
                  {id === 'pitch' ? (
                    <label className="sl-switch"><input type="checkbox" checked={!!val} onChange={(e) => applyStep('pitch', e.target.checked)} /><i /></label>
                  ) : id === 'key' ? (
                    <span className="sl-key">
                      <select value={typeof val === 'number' ? 'fixed' : String(val || 'auto')} onChange={(e) => setCustom({ key: e.target.value === 'fixed' ? 0 : e.target.value })}>
                        <option value="auto">自动挑她舒服的调</option>
                        <option value="none">不移调</option>
                        <option value="fixed">自己定</option>
                      </select>
                      {typeof val === 'number' ? (
                        <input
                          type="number" min={-6} max={6} step={1} value={val} style={{ width: 64 }}
                          onChange={(e) => setCustom({ key: Math.max(-6, Math.min(6, Number(e.target.value) || 0)) })}
                        />
                      ) : null}
                    </span>
                  ) : options.length ? (
                    <select value={val ? String(val) : ''} onChange={(e) => applyStep(id, e.target.value || null)}>
                      {def.required ? null : <option value="">关掉</option>}
                      {options.map((m) => <option key={m.id} value={m.id}>{m.name}{m.installed ? '' : `（要下 ${gb(m.bytes)}）`}</option>)}
                    </select>
                  ) : <span className="sl-link-fixed">{id === 'convert' ? 'SVC 桥' : id === 'load' ? '从本地或搜索' : id === 'analyze' ? '自动' : '—'}</span>}
                </span>
                <span className="sl-link-ops">
                  <button className="sl-ctl sl-small" disabled={i === 0} onClick={() => move(i, -1)} title="上移">↑</button>
                  <button className="sl-ctl sl-small" disabled={i === chain.length - 1 || id === 'load'} onClick={() => move(i, 1)} title="下移">↓</button>
                  <button className="sl-ctl sl-small" disabled={!!def.required} onClick={() => saveChain(chain.filter((x) => x !== id))} title={def.required ? '必选步骤，删不了' : '减掉这一步'}>×</button>
                </span>
              </div>
            );
          })}
        </div>
        <div className="sl-chain-add">
          <select value={addId} onChange={(e) => setAddId(e.target.value)}>
            <option value="">加一步…</option>
            {candidates.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          <button className="sl-btn" disabled={!addId} onClick={() => { const at = chain.indexOf('mix'); const next = [...chain]; next.splice(at < 0 ? next.length : at, 0, addId); saveChain(next); setAddId(''); }}>加上</button>
        </div>
        <div className="sl-studio-sub">这一步跑完才算「学会」；加减只改链路，换配方就回到推荐路线。</div>
      </section>
      <section className="sl-studio-card">
        <div className="sl-studio-h">模型货架</div>
        <div className="sl-studio-sub" style={{ marginBottom: 8 }}>「一键准备」按你当前选的配方装好那几样（推荐配方 = 我们认为最稳的组合）；货架里其他模型是给想折腾的人，能用但不保证效果。自己电脑里已有的，用最底下的「导入」。</div>
        {s.models.map((m) => (
          <div key={m.id} className="sl-shelf-row">
            <div className="sl-shelf-text">
              <div className="sl-shelf-name">{m.name} <em>{gb(m.bytes)}</em></div>
              <div className="sl-shelf-note">{m.note} · {m.license}</div>
              {m.error ? <div className="sl-studio-err">{m.error}</div> : null}
            </div>
            {m.installed ? <span className="sl-shelf-ok">已下好</span>
              : m.downloading ? <span className="sl-shelf-ok">{Math.round((m.downloading.done / Math.max(1, m.downloading.total)) * 100)}%</span>
                : <button className="sl-btn" onClick={() => void post('model', { id: m.id }).then(reload)}>下载</button>}
          </div>
        ))}
        <div className="sl-import">
          <input value={dir} onChange={(e) => setDir(e.target.value)} placeholder="电脑里已经有这些模型？填文件夹路径，按文件名和校验自动认" />
          <button className="sl-btn" onClick={async () => { setNote('在找……'); const r = await post('import', { dirs: [dir] }); setNote(r.ok ? (r.imported.length ? `导入了 ${r.imported.length} 个` : '没找到对得上的文件') : r.error); reload(); }}>导入</button>
        </div>
        {note ? <div className="sl-studio-sub">{note}</div> : null}
      </section>
      <Paths s={s} reload={reload} />
    </>
  );
}

/** Toolchain paths on this machine: it runs without them, but separation will look for paths on the author's machine and fail */
const PATH_FIELDS: Array<{ key: string; label: string; hint: string }> = [
  { key: 'msstPython', label: '分离用的 python', hint: '留空 = 数据目录/msst 的 torch 环境（一键准备装好）' },
  { key: 'msstHome', label: '分离模型目录', hint: '留空 = 数据目录/msst；填了自己的 MSST-GUI 也行，不完整会自动回落' },
  { key: 'logicCkpt', label: '六轨分离权重', hint: 'logic_roformer.pt' },
  { key: 'logicCfg', label: '六轨分离配置', hint: 'logic_pro_config_v1.yaml' },
  { key: 'karaCkpt', label: '拆主唱权重', hint: 'mel_band_roformer_karaoke_becruily.ckpt' },
  { key: 'karaCfg', label: '拆主唱配置', hint: 'config_karaoke_becruily.yaml' },
  { key: 'dereverbCkpt', label: '去混响权重', hint: 'dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt' },
  { key: 'dereverbCfg', label: '去混响配置', hint: 'dereverb_mel_band_roformer_anvuew.yaml' },
  { key: 'svcUrl', label: '换声桥地址', hint: '空 = http://127.0.0.1:9881' },
  { key: 'asrCli', label: 'ASR 程序', hint: 'audiocpp_cli.exe（Qwen 听词 + 对时间，最快；留空 = 数据目录/asr/）' },
  { key: 'asrModel', label: 'ASR 模型', hint: 'qwen3-asr-1.7b-q8_0.gguf' },
  { key: 'asrAligner', label: '对时间模型', hint: 'qwen3-forced-aligner-0.6b-q8_0.gguf' },
  { key: 'whisperCli', label: 'Whisper 程序（兜底）', hint: 'whisper-cli.exe（Vulkan 版，AMD 卡靠它加速认歌词）' },
  { key: 'whisperGgml', label: 'Whisper 模型（兜底）', hint: 'ggml-large-v3.bin' },
  { key: 'msstEntry', label: '启动脚本', hint: '留空用包里自带的 run_msst.py' },
];

function Paths({ s, reload }: { s: StudioState; reload: () => void }) {
  const [v, setV] = useState<Record<string, string>>({});
  const [ckpt, setCkpt] = useState('');
  const [note, setNote] = useState('');
  const inited = useRef(false);
  useEffect(() => {
    if (inited.current || !s.paths) return;
    inited.current = true;
    setV({ ...(s.paths ?? {}) });
    setCkpt(s.paths?.svcCkpt ?? '');
  }, [s.paths]);
  const save = async () => {
    setNote('在存……');
    // svcCkpt is written automatically by the training page; don't submit it here so a stale value can't overwrite it
    const { svcCkpt: _ckpt, ...rest } = v;
    void _ckpt;
    const r = await post('settings', { paths: rest });
    setNote(r.ok ? '路径存好了，下一首学歌就用这些' : (r.error ?? '没存上'));
    reload();
  };
  const useCkpt = async () => {
    if (!ckpt.trim()) { setNote('先填训练出来的 .pt 路径'); return; }
    setNote('在换……桥会在后台重新加载模型，第一次约半分钟');
    const r = await post('svc-model', { path: ckpt.trim() });
    setNote(r.ok ? '桥换好了，下一次学歌就用这个音色' : (r.error ?? '没换成'));
    reload();
  };
  return (
    <section className="sl-studio-card">
      <div className="sl-studio-h">路径</div>
      <div className="sl-studio-sub">这台机器上的工具和模型放哪。<b>一般不用填</b>——留空就是插件自己装好的位置（下面每项后半句写了具体在哪）。听词三件套（ASR 程序/模型/对时间模型）留空 = 找「数据目录/asr/」，没有就回落 whisper；分离那几项留空 = 用「数据目录/msst」（一键准备装的地方），填了不完整的目录会自动回落。</div>
      {PATH_FIELDS.map((f) => (
        <label key={f.key} className="sl-path-row">
          <span>{f.label}</span>
          <input value={v[f.key] ?? ''} placeholder={f.hint} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} />
        </label>
      ))}
      <div className="sl-import">
        <button className="sl-btn" onClick={() => void save()}>保存路径</button>
      </div>
      <div className="sl-studio-h">换声模型</div>
      <div className="sl-studio-sub">就是第 9 节训练出来的 .pt（例如 exp/myvoice/model_20000.pt）。填进来点「换上」，桥会重启引擎载它，不用去命令行改环境变量。</div>
      <div className="sl-import">
        <input value={ckpt} onChange={(e) => setCkpt(e.target.value)} placeholder="训练出来的 model_*.pt 的完整路径" />
        <button className="sl-btn" onClick={() => void useCkpt()}>换上</button>
      </div>
      {note ? <div className="sl-studio-sub">{note}</div> : null}
    </section>
  );
}

/** Toast shown when clicking "learn this one" while learning is not ready: one-click prepare */
export function useLearnReady(): boolean {
  const engine = getEngine();
  return !engine.state.learnMissing;
}
