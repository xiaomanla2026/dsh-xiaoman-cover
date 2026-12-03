/**
 * 学歌设置（ui2）：就绪状态 / 一键准备 / 她的声音 / 配方 / 模型货架。
 * 只调插件自己的 /studio 接口；不引用旧 ui/ 的组件。
 */
import React, { useEffect, useRef, useState } from 'react';

const BASE = '/api/dsh-xiaoman-cover';
const post = (p: string, body: unknown) => fetch(BASE + '/' + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());

interface StudioState {
  mode: 'recipe' | 'manual';
  ready: boolean;
  needs: Array<{ kind: string; id?: string; name: string; bytes?: number }>;
  preparing: boolean;
  prepareError: string | null;
  env: { ready: boolean; steps: Array<{ id: string; name: string; state: string; detail?: string }>; gpu: { name: string; memoryMB: number; vendor?: string } | null };
  recipe: { id: string; name: string; use: Record<string, unknown> };
  recipes: Array<{ id: string; name: string; note: string; use?: { separate: string; karaoke: string | null; dereverb: string | null; lyrics: string | null; pitch: boolean; key: 'auto' | 'none' | number; steps?: Array<{ id: string }> } }>;
  models: Array<{ id: string; step: string; name: string; note: string; license: string; installed: boolean; bytes: number; downloading?: { done: number; total: number }; error?: string }>;
  voices: Array<{ id: string; name: string; index?: string }>;
  voice: string | null;
  mirror: boolean;
  paths: Record<string, string>;
  /** 歌词实际走哪条线：Qwen3-ASR + 对齐器（首选）/ whisper.cpp / faster-whisper 兜底 */
  asr?: { route: 'qwen' | 'whisper-cpp' | 'faster-whisper'; missing?: string[] };
}

const gb = (b: number) => (b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : Math.max(1, Math.round(b / 1e6)) + ' MB');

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
  const load = () => fetch(BASE + '/train').then((r) => r.json()).then((r) => {
    if (r.ok) { setJobs(r.jobs ?? []); setErr(''); } else setErr('训练状态读不到');
  }).catch(() => setErr('训练状态读不到'));
  useEffect(() => {
    void load();
    const tick = () => { void load(); timer.current = window.setTimeout(tick, jobs.length ? 2000 : 5000); };
    timer.current = window.setTimeout(tick, 2000);
    return () => window.clearTimeout(timer.current);
  }, [jobs.length]);
  const start = async () => {
    if (starting) return;
    if (!dir.trim()) { setMsg('先填干声 wav 的目录'); return; }
    setStarting(true); setMsg('开始中……');
    try {
      const r = await post('train-start', { datasetDir: dir.trim(), name: name.trim() || undefined });
      setMsg(r.ok ? '开始了：' + r.job.name + '（后台跑，进度下面看）' : '没开始：' + r.error);
      void load();
    } finally { setStarting(false); }
  };
  const j = jobs[jobs.length - 1];
  const stateText = j ? (TRAIN_STATE[j.state] ?? j.state) : '';
  return (
    <section className="xm-panel">
      <div className="xm-panel-h xm-train-head" onClick={() => setOpen((v) => !v)}>
        <span>训练音色模型{j ? ' · ' + stateText : ''}</span>
        <span className="xm-sub" style={{ margin: 0 }}>{open ? '收起' : '展开'}</span>
      </div>
      {open ? (
        <>
          <div className="xm-sub">给她一段干净的干声（清唱、朗读，至少 3 个 wav），用官方 DDSP-SVC 6.3 在这台电脑上训。要显卡：N 卡、A 卡都能跑；没独立显卡不建议训（要几个小时）。</div>
          <input className="xm-input" value={dir} onChange={(e) => setDir(e.target.value)} placeholder="干声 wav 目录（绝对路径）" style={{ marginTop: 10 }} />
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <input className="xm-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="模型名（可选）" style={{ flex: 1 }} />
            <button className="xm-btn xm-btn-sm" disabled={starting} onClick={() => void start()}>{starting ? '提交中…' : '开始训练'}</button>
          </div>
          {msg ? <div className="xm-sub" style={{ marginTop: 8 }}>{msg}</div> : null}
          {err ? <div className="xm-warn is-bad" style={{ marginTop: 8 }}>{err}</div> : null}
          {j ? (
            <div style={{ marginTop: 10 }}>
              <div className="xm-sub">{j.name}：{stateText} · {j.label}{j.reason ? '（' + j.reason + '）' : ''}</div>
              {j.tail.length ? <pre className="xm-tail">{j.tail.slice(-5).join('\n')}</pre> : null}
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

const STEP_LIB: Array<{ id: string; name: string; required?: boolean }> = [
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

const PATH_FIELDS: Array<{ key: string; label: string; hint: string }> = [
  { key: 'msstPython', label: '分离用的 python', hint: '留空 = 数据目录/msst 的 torch 环境' },
  { key: 'msstHome', label: '分离模型目录', hint: '留空 = 数据目录/msst' },
  { key: 'logicCkpt', label: '六轨分离权重', hint: 'logic_roformer.pt' },
  { key: 'logicCfg', label: '六轨分离配置', hint: 'logic_pro_config_v1.yaml' },
  { key: 'karaCkpt', label: '拆主唱权重', hint: 'mel_band_roformer_karaoke_becruily.ckpt' },
  { key: 'karaCfg', label: '拆主唱配置', hint: 'config_karaoke_becruily.yaml' },
  { key: 'dereverbCkpt', label: '去混响权重', hint: 'dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt' },
  { key: 'dereverbCfg', label: '去混响配置', hint: 'dereverb_mel_band_roformer_anvuew.yaml' },
  { key: 'svcUrl', label: '换声桥地址', hint: '空 = http://127.0.0.1:9881' },
  { key: 'asrCli', label: 'ASR 程序', hint: '留空 = 数据目录/asr/' },
  { key: 'asrModel', label: 'ASR 模型', hint: 'qwen3-asr-1.7b-q8_0.gguf' },
  { key: 'asrAligner', label: '对时间模型', hint: 'qwen3-forced-aligner-0.6b-q8_0.gguf' },
  { key: 'whisperCli', label: 'Whisper 程序（兜底）', hint: 'whisper-cli.exe' },
  { key: 'whisperGgml', label: 'Whisper 模型（兜底）', hint: 'ggml-large-v3.bin' },
  { key: 'msstEntry', label: '启动脚本', hint: '留空用包里自带的 run_msst.py' },
  { key: 'modelsDir', label: '模型目录（货架）', hint: '留空 = 数据目录/models；改完要重启' },
];

function Advanced({ s, reload }: { s: StudioState; reload: () => void }) {
  const [advOpen, setAdvOpen] = useState(false);
  const [openStep, setOpenStep] = useState<Record<string, boolean>>({});
  const [pathOpen, setPathOpen] = useState(false);
  const use = s.recipe.use;
  const setCustom = (patch: Record<string, unknown>) => void post('recipe', { id: 'custom', custom: { ...use, ...patch } }).then(reload);
  const chain = (use.steps as Array<{ id: string }> | undefined)?.length
    ? (use.steps as Array<{ id: string }>).map((x) => x.id)
    : ['load', 'separate', ...(use.karaoke ? ['karaoke'] : []), ...(use.dereverb ? ['dereverb'] : []), ...(use.pitch ? ['pitch'] : []), 'key', 'convert', 'analyze', 'mix', 'lyrics'];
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
  const candidates = STEP_LIB.filter((d) => !chain.includes(d.id));
  const stepText = (id: string, val: unknown): string => {
    if (id === 'pitch') return val ? '开' : '关';
    if (id === 'key') return typeof val === 'number' ? '定 ' + val + ' 半音' : val === 'none' ? '不移调' : '自动';
    const opts = s.models.filter((m) => m.step === id);
    if (!opts.length) return id === 'convert' ? 'SVC 桥' : id === 'load' ? '从本地或搜索' : id === 'analyze' ? '自动' : '—';
    if (!val) return '关掉';
    const m = opts.find((x) => x.id === val);
    return m ? m.name : String(val);
  };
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
    const rest = { ...v };
    delete rest.svcCkpt;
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
    <section className="xm-panel">
      <div className="xm-panel-h xm-train-head" onClick={() => setAdvOpen((x) => !x)}>
        <span>高级设置：链路步骤、路径、换声模型</span>
        <span className="xm-sub" style={{ margin: 0 }}>{advOpen ? '收起' : '展开'}</span>
      </div>
      {advOpen ? (
        <>
          <div className="xm-sub">链路：每一步的顺序和用哪个模型。加减只改链路，换配方就回到推荐路线。</div>
          <div className="xm-chain">
            {chain.map((id, i) => {
              const def = STEP_LIB.find((x) => x.id === id) ?? { id, name: id };
              const options = s.models.filter((m) => m.step === id);
              const val = use[id];
              return (
                <div key={id} className="xm-link" onClick={() => setOpenStep((o) => ({ ...o, [id]: !o[id] }))}>
                  <span className="xm-link-n">{i + 1}</span>
                  <span className="xm-link-name">{def.name}</span>
                  {!openStep[id] ? <span className="xm-link-now">{stepText(id, val)}</span> : null}
                  <span className="xm-link-ctl" style={{ display: openStep[id] ? undefined : 'none' }} onClick={(e) => e.stopPropagation()}>
                    {id === 'pitch' ? (
                      <label className="xm-switch"><input type="checkbox" checked={!!val} onChange={(e) => applyStep('pitch', e.target.checked)} /><i /></label>
                    ) : id === 'key' ? (
                      <span className="xm-key">
                        <select value={typeof val === 'number' ? 'fixed' : String(val || 'auto')} onChange={(e) => setCustom({ key: e.target.value === 'fixed' ? 0 : e.target.value })}>
                          <option value="auto">自动挑她舒服的调</option>
                          <option value="none">不移调</option>
                          <option value="fixed">自己定</option>
                        </select>
                        {typeof val === 'number' ? <input className="xm-input xm-num" type="number" min={-6} max={6} value={val} onChange={(e) => setCustom({ key: Math.max(-6, Math.min(6, Number(e.target.value) || 0)) })} /> : null}
                      </span>
                    ) : options.length ? (
                      <select value={val ? String(val) : ''} onChange={(e) => applyStep(id, e.target.value || null)}>
                        {def.required ? null : <option value="">关掉</option>}
                        {options.map((m) => <option key={m.id} value={m.id}>{m.name}{m.installed ? '' : '（要下 ' + gb(m.bytes) + '）'}</option>)}
                      </select>
                    ) : <span className="xm-link-fixed">{id === 'convert' ? 'SVC 桥' : id === 'load' ? '从本地或搜索' : id === 'analyze' ? '自动' : '—'}</span>}
                  </span>
                  <span className="xm-link-ops" onClick={(e) => e.stopPropagation()}>
                    <button className="xm-mini-btn" title="上移" onClick={() => move(i, -1)}>↑</button>
                    <button className="xm-mini-btn" title="下移" onClick={() => move(i, 1)}>↓</button>
                  </span>
                </div>
              );
            })}
            <div className="xm-chain-add">
              <select defaultValue="" onChange={(e) => {
                const id = e.target.value;
                if (!id) return;
                const m = s.models.find((x) => x.step === id && x.installed) ?? s.models.find((x) => x.step === id);
                applyStep(id, id === 'pitch' ? true : (m ? m.id : true));
                e.currentTarget.value = '';
              }}>
                <option value="">＋ 加一步……</option>
                {candidates.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
          </div>

          <div className="xm-panel-h xm-train-head" style={{ marginTop: 16 }} onClick={() => setPathOpen((x) => !x)}>
            <span>路径</span>
            <span className="xm-sub" style={{ margin: 0 }}>{pathOpen ? '收起' : '展开'}</span>
          </div>
          {pathOpen ? (<>
            <div className="xm-sub">一般不用填：留空就是插件自己装好的位置。</div>
            {PATH_FIELDS.map((f) => (
              <label key={f.key} className="xm-path-row">
                <span>{f.label}</span>
                <input className="xm-input" value={v[f.key] ?? ''} placeholder={f.hint} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} />
              </label>
            ))}
            <button className="xm-btn xm-btn-sm" style={{ marginTop: 8 }} onClick={() => void save()}>保存路径</button>
          </>) : null}

          <div className="xm-panel-h" style={{ marginTop: 16 }}>换声模型</div>
          <div className="xm-sub">训练出来的 model_*.pt 填这里，「换上」后桥会重启引擎载它。</div>
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <input className="xm-input" value={ckpt} onChange={(e) => setCkpt(e.target.value)} placeholder="model_*.pt 的完整路径" style={{ flex: 1 }} />
            <button className="xm-btn xm-btn-sm" onClick={() => void useCkpt()}>换上</button>
          </div>
          {note ? <div className="xm-sub" style={{ marginTop: 8 }}>{note}</div> : null}
        </>
      ) : null}
    </section>
  );
}

export function StudioSheet({ onClose }: { onClose: () => void }) {
  const [s, setS] = useState<StudioState | null>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [prepBusy, setPrepBusy] = useState(false);
  const [installDir, setInstallDir] = useState('');
  const normalizeDir = () => {
    const v = installDir.trim();
    if (/^[A-Za-z]:[\\/]?$/.test(v)) setInstallDir(v.replace(/[\\/]+$/, '') + '/DSH-唱歌');
  };
  useEffect(() => { if (s?.paths) setInstallDir(s.paths.installDir ?? ''); }, [s?.paths?.installDir]);
  const [shelfOpen, setShelfOpen] = useState(false);
  const timer = useRef(0);

  const load = () => {
    fetch(BASE + '/studio').then((r) => r.json()).then((r) => {
      if (r.ok) { setS(r); setErr(''); } else setErr('读不到设置，等一下重试');
    }).catch(() => setErr('连不上插件接口'));
  };

  useEffect(() => {
    void load();
    const tick = () => { void load(); timer.current = window.setTimeout(tick, 2000); };
    timer.current = window.setTimeout(tick, 1500);
    return () => window.clearTimeout(timer.current);
  }, []);

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    const pth = Array.from(files).find((f) => /\.(pth|pt)$/i.test(f.name));
    const idx = Array.from(files).find((f) => /\.index$/i.test(f.name));
    if (!pth) { setMsg('要一个声音模型：DDSP-SVC 6.3 练出来的 .pt'); return; }
    setMsg('正在导入 ' + pth.name + '……');
    const up = (f: File, kind: string, id?: string) => fetch(BASE + '/voice?kind=' + kind + '&name=' + encodeURIComponent(f.name) + (id ? '&id=' + id : ''), { method: 'POST', body: f }).then((r) => r.json());
    const a = await up(pth, 'model');
    if (!a.ok) { setMsg('导入失败：' + a.error); return; }
    if (idx) await up(idx, 'index', a.id);
    setMsg('导入好了：' + pth.name.replace(/\.(pth|pt)$/i, ''));
    void load();
  };

  const needBytes = (s?.needs ?? []).reduce((sum, n) => sum + (n.bytes ?? 0), 0);
  const downloading = s?.models.filter((m) => m.downloading) ?? [];

  return (
    <div className="xm-overlay">
      <div className="xm-scrim" onClick={onClose} />
      <div className="xm-drawer xm-studio">
        <div className="xm-drawer-head">
          <div className="xm-drawer-title">学歌设置</div>
          <div className="xm-drawer-sub" style={{ margin: 0 }}>{s ? (s.ready ? '一切就绪，可以学歌了' : '还差几样，一键补上') : '……'}</div>
          <button className="xm-x" onClick={onClose}>✕</button>
        </div>
        {err ? <div className="xm-warn is-bad">{err}</div> : null}

        {s ? (
          <section className="xm-panel">
            <div className="xm-panel-h">准备</div>
            {s.ready ? (
              <div className="xm-sub">都好了：学歌环境、分离模型、歌词模型都在。只有第一次要装，以后学歌不用再管。</div>
            ) : (<>
            <div className="xm-install">
              <span className="xm-install-label">装到</span>
              <input className="xm-input" value={installDir} placeholder="留空 = 数据目录" onChange={(e) => setInstallDir(e.target.value)} onBlur={normalizeDir} />
              <button className="xm-btn xm-btn-sm" onClick={() => {
                const patch: Record<string, string> = { installDir };
                if (!s?.paths?.modelsDir) patch.modelsDir = installDir.trim() ? installDir.trim().replace(/[\\/]+$/, '') + '/models' : '';
                void post('settings', { paths: patch }).then((r) => setMsg(r.ok ? '存好了：六轨/听词装这里，货架模型也放这（重启生效）' : (r.error ?? '没存上')));
              }}>保存</button>
            </div>
            <div className="xm-sub" style={{ marginTop: 4 }}>大模型最多约 15G：不建议装 C 盘。只填盘符（如 F:/）会自动建「DSH-唱歌」文件夹，下次准备装这里。</div>
            <div className="xm-needs">
              {s.needs.length ? s.needs.map((n, i) => (
                <div key={n.kind + (n.id ?? String(i))} className="xm-need"><i />{n.name}{n.bytes ? <em>{gb(n.bytes)}</em> : null}</div>
              )) : <div className="xm-need">该有的都有，可以学歌了</div>}
            </div>
            <button className="xm-btn xm-btn-primary xm-big" disabled={s.preparing || prepBusy} onClick={() => {
              if (prepBusy) return;
              setPrepBusy(true);
              void post('prepare', {}).then(() => setTimeout(load, 500));
              setTimeout(() => setPrepBusy(false), 3000);
            }}>
              {s.preparing ? '正在准备……（可以关掉这里，后台继续）' : '一键准备（约 ' + gb(needBytes) + '）'}
            </button>
            {s.prepareError ? <div className="xm-warn is-bad" style={{ marginTop: 10 }}>没装成：{s.prepareError}。网络不好时再点一次会接着装。</div> : null}
            {s.preparing ? (
              <div className="xm-steps">
                {s.env.steps.map((x) => (
                  <div key={x.id} className="xm-step"><i className={'is-' + x.state} />{x.name}{x.detail ? <span>{x.detail}</span> : null}</div>
                ))}
                {downloading.map((m) => (
                  <div key={m.id} className="xm-step">
                    <i className="is-running" />下载 {m.name}
                    <span>{gb(m.downloading!.done)} / {gb(m.downloading!.total)}</span>
                    <div className="xm-job-bar" style={{ width: '100%', marginTop: 4 }}><i style={{ width: (m.downloading!.done / Math.max(1, m.downloading!.total)) * 100 + '%' }} /></div>
                  </div>
                ))}
              </div>
            ) : null}
            </>)}
          </section>
        ) : null}

        <section className="xm-panel">
          <div className="xm-panel-h">她的声音</div>
          {s?.voices.length ? (
            <div className="xm-voices">
              {s.voices.map((v) => (
                <button key={v.id} className={'xm-voice' + (v.id === s.voice ? ' is-on' : '')} onClick={() => { void post('voice-use', { id: v.id }).then(load); }}>🎤 {v.name}</button>
              ))}
            </div>
          ) : <div className="xm-sub">还没导入声音。学歌要一个 DDSP-SVC 6.3 练出来的 .pt。</div>}
          <label className="xm-drop">
            <input type="file" multiple accept=".pth,.pt,.index" onChange={(e) => void upload(e.target.files)} />
            把 .pt 拖到这里，或者点这里选文件
          </label>
          {msg ? <div className="xm-sub">{msg}</div> : null}
        </section>

        <TrainCard />

        <section className="xm-panel">
          <div className="xm-panel-h">配方</div>
          <div className="xm-seg">
            {s?.recipes.map((r) => (
              <button key={r.id} className={r.id === s?.recipe.id ? 'is-on' : ''} onClick={() => { void post('recipe', { id: r.id }).then(load); }} title={r.note}>{r.name}</button>
            ))}
          </div>
          <div className="xm-sub" style={{ marginTop: 8 }}>{s?.recipes.find((r) => r.id === s?.recipe.id)?.note ?? '每一步自己选。'}</div>
          {s ? (() => {
            const cur = s.recipes.find((r) => r.id === s.recipe.id);
            const use = cur?.use;
            if (!use) return null;
            const nm = (id: string | null) => (id ? s.models.find((m) => m.id === id)?.name ?? id : '');
            const svc = (use as { svc?: { step?: number; chunkSec?: number } }).svc;
            // 货架上的 whisper-large-v3 只是兜底名；真正跑的是设置里那三件套（Qwen3-ASR + 强制对齐）
            const showLyrics = (id: unknown, route?: string) => {
              if (!id) return '关';
              if (route === 'qwen') return 'Qwen3-ASR 1.7B + 对齐器 0.6B';
              if (route === 'whisper-cpp') return 'Whisper（Vulkan，兜底）';
              if (route === 'faster-whisper') return 'faster-whisper（兜底）';
              return nm(String(id));
            };
            const rows: Array<[string, string]> = [
              ['分离', nm(use.separate) || '不分离'],
              ['拆主唱', use.karaoke ? nm(use.karaoke) : '不拆（和声留着）'],
              ['去混响', use.dereverb ? nm(use.dereverb) : '不去'],
              ['修音', use.pitch ? '开（自动修正音高）' : '关'],
              ['整首定调', use.key === 'none' ? '不移调' : use.key === 'auto' ? '自动' : '定 ' + use.key + ' 个半音'],
              ['听词对时', showLyrics(use.lyrics, s.asr?.route)],
              ['换声', 'SVC 桥（DDSP-SVC 6.3）' + (svc?.step ? ` · ${svc.step} 步` : ' · 模型默认 25 步') + (svc?.chunkSec ? ` · ${svc.chunkSec} 秒一段` : ' · 整首一次')],
            ];
            return (
              <div className="xm-recipe-detail">
                <div className="xm-recipe-title">现在用「{cur!.name}」会这样跑：</div>
                {rows.map(([k, v]) => (
                  <div key={k} className="xm-recipe-row"><span>{k}</span><b>{v}</b></div>
                ))}
                {svc?.step ? (
                  <div className="xm-warn is-tip" style={{ marginTop: 10 }}>
                    换声按 <b>{svc.step} 步</b>扩散{svc.chunkSec ? `、${svc.chunkSec} 秒一段` : ''}：实测 60 秒一段，{svc.step >= 40 ? '50 步约 37 秒' : '25 步约 20 秒'}。显卡够就保持 {svc.step} 步，气声和尾音更细；赶时间切「快速」。这个参数不填时，引擎用它自带的 25 步。
                  </div>
                ) : null}
                {s.asr?.route !== 'qwen' && use.lyrics ? (
                  <div className="xm-warn" style={{ marginTop: 10 }}>
                    听词现在没用 Qwen：{s.asr?.missing?.length ? `缺 ${s.asr.missing.map((f) => f.split(/[\\/]/).pop()).join('、')}` : '三件套没配齐'}，会退回 {s.asr?.route === 'whisper-cpp' ? 'Whisper（Vulkan）' : 'faster-whisper'}。要 Qwen 路线就在下面「路径」里把 ASR 程序 / 模型 / 对时间模型填好。
                  </div>
                ) : null}
                {use.steps?.length ? <div className="xm-sub">这条链路是自定义的 {use.steps.length} 步，顺序在下面「高级」里看。</div> : null}
              </div>
            );
          })() : null}
        </section>

        <section className="xm-panel">
          <div className="xm-panel-h xm-train-head" onClick={() => setShelfOpen((v) => !v)}>
            <span>模型货架（{(s?.models ?? []).length} 个）</span>
            <span className="xm-sub" style={{ margin: 0 }}>{shelfOpen ? '收起' : '展开'}</span>
          </div>
          {shelfOpen ? (<>
          <div className="xm-sub">「一键准备」按当前配方装好那几样；货架里其他模型是给想折腾的人。</div>
          <div className="xm-models">
            {(s?.models ?? []).map((m) => (
              <div key={m.id} className="xm-model">
                <div className="xm-model-text">
                  <div className="xm-model-name">{m.name} <em>{gb(m.bytes)}</em></div>
                  <div className="xm-model-note">{m.note} · {m.license}</div>
                  {m.error ? <div className="xm-warn is-bad" style={{ marginTop: 6 }}>{m.error}</div> : null}
                </div>
                {m.installed ? <span className="xm-model-ok">已下好</span>
                  : m.downloading ? <span className="xm-model-ok">{Math.round((m.downloading.done / Math.max(1, m.downloading.total)) * 100)}%</span>
                    : <button className="xm-btn xm-btn-sm" onClick={() => { void post('model', { id: m.id }).then(load); }}>下载</button>}
              </div>
            ))}
          </div>
          </>) : null}
        </section>

        {s ? <Advanced s={s} reload={load} /> : null}
      </div>
    </div>
  );
}
