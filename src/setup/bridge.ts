/** Voice-conversion bridge / DDSP-SVC engine installers extracted from Setup. All plugin asset paths are passed in by setup.ts so URL resolution stays unchanged. */
import { openSync, closeSync, existsSync, readFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { copyFile, cp, link, mkdir, readdir, rename, rm, stat, unlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { TSINGHUA, DDSP_SRC_URLS, CONTENTVEC_URLS, NSF_URLS, RMVPE_URLS, RMVPE_ZIP_URLS, RMVPE_SIZE, RMVPE_SHA256, CONTENTVEC_SIZE, CONTENTVEC_SHA256, DDSP_VOCODER_SIZE, DDSP_VOCODER_SHA256, NSF_MODEL_SIZE, NSF_MODEL_SHA256, type StepState } from './constants';
import { run, downloadAny, downloadTo, downloadVerified, verifyFile } from './runtime';

export interface BridgeInstallCtx {
  home: string;
  python: string;
  resolvedSvcUrl: () => string;
  pitchEngine?: () => string;
  bridgeSrcDir: string;
  bridgeDir: string;
  ddsp63ServerPath: string;
  preprocessOnePath: string;
  ddspServerPath: string;
  pitchAssetsDir: string;
}

export interface SvcInstallCtx {
  home: string;
  python: string;
  uv: string;
  bridgeDir: string;
  ddsp63ServerPath: string;
  preprocessOnePath: string;
  ddspServerPath: string;
  pitchAssetsDir: string;
}

  export async function installBridgeCtx(ctx: BridgeInstallCtx, start = true): Promise<string | { detail: string; state: StepState }> {
    const { home, python, resolvedSvcUrl, pitchEngine, bridgeSrcDir, ddsp63ServerPath, preprocessOnePath, ddspServerPath, pitchAssetsDir } = ctx;
    const health = async () => {
      try {
        const base = resolvedSvcUrl();
        const r = await fetch(`${base}/health`, { signal: AbortSignal.timeout(2000) });
        return (await r.json()) as { ready?: boolean; engine?: string; lastError?: string | null; home?: string; bridgePid?: number; bridgeVersion?: number; parentPid?: number; parentPids?: number[] };
      } catch {
        return null;
      }
    };
    const dst = join(home, 'bridge');
    // 干净安装的引擎目录（svc/ 有官方源码、还没有 exp/）也要有起引擎的脚本，否则桥会找不到自己的引擎
    const svcDir = join(home, 'svc');
    // svc/ 里只要有引擎源码（ddsp/ 或已解压的 exp/）就得补上起引擎的脚本：老条件要求「有 ddsp/ 且没 exp/」，exp/ 一存在就永远不复制，桥只能回退到开发机路径
    if (existsSync(svcDir)) {
      // always refresh our server wrapper from the plugin (it is ours, not user data), so new pitch backends take effect after upgrade
      const srv63 = ddsp63ServerPath;
      if (existsSync(srv63)) await copyFile(srv63, join(svcDir, 'ddsp63_server.py')).catch(() => '');
      const f0Srv = join(dirname(srv63), 'f0_server.py');
      if (existsSync(f0Srv)) await copyFile(f0Srv, join(svcDir, 'f0_server.py')).catch(() => '');
      // bundled pitch models/code: engine falls back to <svc>/pitch if an older bridge has no DSVC_PITCH_ASSETS in its env
      const pitchAssets = pitchAssetsDir;
      if (existsSync(pitchAssets)) await cp(pitchAssets, join(svcDir, 'pitch'), { recursive: true, force: true }).catch(() => '');
    }
    // 只有「自己起的桥」活着才算就绪：9881 上可能是别的 DSH 实例起的桥，口令不通，拿它当自己的会悄悄降级成原声
    const mine = existsSync(join(dst, 'server.mjs'));
    const alive = await health();
    // 严格比对 home：旧桥 /health 没有 home 字段时不能再当自己人（会连到别人的引擎/模型）
    const rightHome = !!alive?.home && alive.home === dst;
    const src = bridgeSrcDir;
    if (!existsSync(join(src, 'server.mjs'))) {
      return { detail: '插件包里没有 bridge/，跳过（不影响学歌，会用原声）', state: 'skipped' };
    }
    await mkdir(dst, { recursive: true });
    let changed = false;
    for (const f of ['server.mjs', 'ddsp63_server.py', 'f0_server.py', 'dsvc_server.py', 'README.md']) {
      if (!existsSync(join(src, f))) continue;
      const want = readFileSync(join(src, f));
      // 2026-12-20：内容一样就不重写（以前每次都 copyFile，Windows 上并发 ensure/另一个宿主正在读时会出现 EBUSY 导致起桥失败）
      let old: Buffer | null = null;
      for (let attempt = 0; attempt < 6; attempt++) {
        try { old = existsSync(join(dst, f)) ? readFileSync(join(dst, f)) : null; break; } catch { await new Promise((r) => setTimeout(r, 80)); }
      }
      if (old && old.equals(want)) continue;
      changed = true;
      for (let attempt = 0; attempt < 8; attempt++) {
        try { await copyFile(join(src, f), join(dst, f)); break; } catch (e) {
          if (attempt === 7) throw e;
          await new Promise((r) => setTimeout(r, 80));
        }
      }
    }
    // 桥脚本有更新时先把同 home 的旧桥停掉，否则新桥会因为端口被旧版占着而退出复用旧代码
    if (alive && mine && rightHome && changed && alive.bridgePid) {
      try {
        const tokenPath = join(dst, 'token');
        const tok = existsSync(tokenPath) ? readFileSync(tokenPath, 'utf8').trim() : '';
        await fetch(`${resolvedSvcUrl()}/stop-engine`, { headers: tok ? { 'x-svc-token': tok } : {}, signal: AbortSignal.timeout(4000) }).catch(() => undefined);
        process.kill(alive.bridgePid);
      } catch { /* 旧桥可能已退出 */ }
      for (let i = 0; i < 12; i++) {
        await new Promise((r) => setTimeout(r, 250));
        const h = await health();
        if (!h || h.home !== dst) break;
      }
    }
    // 2026-12-20：同一数据目录、同版本的活桥直接复用（不管是哪个宿主起的——比如 DSH 和桌面版同时开着），绝不再起第二个。
    // 复用前如果自己还没登记成这个桥的宿主，就 /adopt 登记一下：这样任一宿主退出桥不会被误收，所有宿主都退出了桥才自己收尾。
    if (alive && mine && rightHome && !!alive.bridgePid && alive.bridgeVersion === 4 && !changed) {
      const pids = Array.isArray(alive.parentPids) && alive.parentPids.length ? alive.parentPids : [alive.parentPid || 0];
      if (start && !pids.includes(process.pid)) {
        try {
          const tokPath = join(dst, 'token');
          const tok = existsSync(tokPath) ? readFileSync(tokPath, 'utf8').trim() : '';
          await fetch(`${resolvedSvcUrl()}/adopt`, { method: 'POST', headers: { 'content-type': 'application/json', ...(tok ? { 'x-svc-token': tok } : {}) }, body: JSON.stringify({ pid: process.pid }), signal: AbortSignal.timeout(2500) });
        } catch { /* 登记失败也先复用；下一次 ensureBridge 会再登记，宿主退出有 watchdog 兜底 */ }
      }
      return alive.ready ? `桥已经在跑（换声引擎 ${alive.engine || '就绪'}）` : (start ? '桥已经在跑（引擎空闲，换声时自己起）' : '换声桥文件就位（学歌/修音重唱时才启动）');
    }
    // 2026-12-20：一键准备只放好桥的脚本，不起常驻进程；等真的学歌/修音重唱/换声音时才 ensureBridge 拉起它
    if (!start) {
      if (alive && mine && rightHome && alive.bridgeVersion !== 4 && alive.bridgePid) {
        // 旧版常驻桥（会留下孤儿）在准备时顺手收掉
        try { process.kill(alive.bridgePid); } catch { /* 已经没了 */ }
      }
      return '换声桥文件就位（学歌/修音重唱时才启动）';
    }
    // 旧版桥或脚本有更新：不复用旧进程，直接起新版（端口被旧桥占着时新 server.mjs 会自己换端口；插件按新 port 文件连它）

    const bin = ['node', 'node.exe'].find((c) => spawnSync(c, ['-v'], { windowsHide: true }).status === 0);
    if (!bin) return { detail: '没找到 Node.js，桥没起（可以在设置里填你自己的换声服务地址）', state: 'skipped' };
    const log = openSync(join(home, 'bridge.log'), 'a');
    let closeLog = true;
    try {
      // the bridge must be able to launch the engine itself: engine directory, python and port all have to be told to it (otherwise it only forwards)
      const port = (() => {
        try { return new URL(resolvedSvcUrl()).port || '9881'; } catch { return '9881'; }
      })();
      // 只有本数据目录里有完整引擎（ddsp63_server.py）时才把引擎目录交给桥；老安装仍回退到桥里写死的开发机路径
      const ownEngine = existsSync(join(home, 'svc', 'ddsp63_server.py'));
      spawn(bin, [join(dst, 'server.mjs')], {
        detached: true,
        stdio: ['ignore', log, log],
        windowsHide: true,
        env: {
          ...process.env,
          SVC_HOME: dst,
          ...(ownEngine ? { DSVC_HOME: join(home, 'svc'), DSVC_PY: python } : {}),
    DSVC_PITCH: pitchEngine?.() ?? 'rmvpe',
          // bundled pitch extractors (Pitchy-Sing ONNX model + its Python code) live next to the plugin
          DSVC_PITCH_ASSETS: pitchAssetsDir,
          DSH_BRIDGE_PARENT_PID: String(process.pid),
          PORT: port,
        },
      }).unref();
      closeSync(log); closeLog = false;
    } catch (e) {
      return { detail: `桥起不来：${(e as Error).message}`, state: 'skipped' };
    } finally {
      if (closeLog) { try { closeSync(log); } catch { /* ignore */ } }
    }
    // wait until our own home answers (may take a bit longer on first start)
    let up: Awaited<ReturnType<typeof health>> = null;
    for (let i = 0; i < 15; i++) {
      await new Promise((r) => setTimeout(r, 500));
      const h = await health();
      if (h && h.home === dst) { up = h; break; }
    }
    if (!up) return { detail: '桥没起来（看数据目录里的 bridge.log）', state: 'skipped' };
    // 并发起桥时可能是同一 home 的另一个进程先绑定了端口（它写了自己的 port、或者别的宿主已在跑）——把自己的 PID 登记进去复用
    const upPids = Array.isArray((up as { parentPids?: number[] }).parentPids) ? (up as { parentPids: number[] }).parentPids : [up.parentPid || 0];
    if (!upPids.includes(process.pid)) {
      try {
        const tokPath = join(dst, 'token');
        const tok = existsSync(tokPath) ? readFileSync(tokPath, 'utf8').trim() : '';
        await fetch(`${resolvedSvcUrl()}/adopt`, { method: 'POST', headers: { 'content-type': 'application/json', ...(tok ? { 'x-svc-token': tok } : {}) }, body: JSON.stringify({ pid: process.pid }), signal: AbortSignal.timeout(2500) });
      } catch { /* ignore */ }
    }
    return up.ready
      ? `桥起好了（换声引擎 ${up.engine || '就绪'}）`
      : '桥起好了，但换声引擎没配（想换成你唱的音色得有自己的 Diffusion-SVC 环境，见文档）';
  }

  export async function installSvcCtx(ctx: SvcInstallCtx): Promise<string | { detail: string; state: StepState }> {
    const { home, python, uv, bridgeDir, ddsp63ServerPath, preprocessOnePath, ddspServerPath, pitchAssetsDir } = ctx;
    const dir = join(home, 'svc');
    const unzip = async (zip: string, to: string) => {
      await mkdir(to, { recursive: true });
      if (process.platform === 'win32') {
        // pass paths through env so a quote in the path can't break/inject the PowerShell command
        await run('powershell', ['-NoProfile', '-Command', 'Expand-Archive -LiteralPath $env:XM_ZIP -DestinationPath $env:XM_DST -Force'], { ...process.env, XM_ZIP: zip, XM_DST: to });
      } else {
        await run('unzip', ['-o', '-q', zip, '-d', to], process.env);
      }
    };
    const findFile = async (root: string, name: string): Promise<string> => {
      for (const e of await readdir(root, { withFileTypes: true })) {
        const p = join(root, e.name);
        if (e.isDirectory()) { const hit = await findFile(p, name); if (hit) return hit; }
        else if (e.name === name) return p;
      }
      return '';
    };
    /**
     * 2026-12-20：确保 pretrain/rmvpe/model.pt 是 230917 官方版（368,492,925 字节，sha256 19dc…）。
     * 旧地址下到的 181MB rmvpe2 会让 DDSP 引擎启动即 KeyError('model') → 换声失败静默退回原唱。这里按大小+sha256 强制校验，坏文件删掉重下；已有旧安装里的坏文件也会被换掉。
     */
    const ensureRmvpe = async (): Promise<void> => {
      const rp = join(dir, 'pretrain', 'rmvpe', 'model.pt');
      const good = async (): Promise<boolean> => {
        try {
          const st = await stat(rp);
          if (st.size !== RMVPE_SIZE) return false;
          return createHash('sha256').update(readFileSync(rp)).digest('hex') === RMVPE_SHA256;
        } catch { return false; }
      };
      if (await good()) return;
      await rm(rp, { force: true }).catch(() => '');
      await mkdir(join(dir, 'pretrain', 'rmvpe'), { recursive: true });
      let lastErr: unknown = null;
      // 1) 直链文件（我们自己的魔搭镜像）
      for (const u of RMVPE_URLS) {
        try {
          await rm(rp, { force: true }).catch(() => '');
          await downloadAny([u], rp);
          if (await good()) return;
          lastErr = new Error('RMVPE 下载完成但大小/sha256 不对');
        } catch (e) { lastErr = e; }
      }
      // 2) 官方 GitHub release 的 rmvpe.zip（解出 model.pt）
      for (const zu of RMVPE_ZIP_URLS) {
        const z = join(home, 'rmvpe-230917.zip');
        const ntmp = join(home, '_rmvpe_unzip');
        try {
          await rm(z, { force: true }).catch(() => '');
          await rm(ntmp, { recursive: true, force: true }).catch(() => '');
          await downloadTo(zu, z);
          await unzip(z, ntmp);
          const hit = await findFile(ntmp, 'model.pt');
          if (hit) { await rm(rp, { force: true }).catch(() => ''); await copyFile(hit, rp); }
          await rm(ntmp, { recursive: true, force: true }).catch(() => '');
          await rm(z, { force: true }).catch(() => '');
          if (await good()) return;
          lastErr = new Error('官方 rmvpe.zip 解出的 model.pt 大小/sha256 不对');
        } catch (e) { lastErr = e; }
      }
      await rm(rp, { force: true }).catch(() => '');
      throw new Error('RMVPE 音高模型下载/校验不通过：' + String((lastErr as Error)?.message || lastErr || '未知错误').slice(0, 160));
    };
    const depsOk = await run(
      python,
      ['-c', 'import fastapi, uvicorn, multipart, torchcrepe, torchfcpe, pyworld, parselmouth, soundfile, resampy, sklearn, transformers, yaml'],
      { ...process.env, cwd: dir },
    ).then(() => true, () => false);
    if (existsSync(join(dir, 'ddsp', 'vocoder.py')) && depsOk) {
      // engine installed by an older version: add our single-process preprocessing (official preprocess.py spawns on Windows and hits the DotDict pickle issue)
      const one = preprocessOnePath;
      if (existsSync(one) && !existsSync(join(dir, 'preprocess_one.py'))) await copyFile(one, join(dir, 'preprocess_one.py')).catch(() => '');
      const srv63 = ddsp63ServerPath;
      if (existsSync(srv63)) await copyFile(srv63, join(dir, 'ddsp63_server.py')).catch(() => '');
      const f0Srv = join(dirname(srv63), 'f0_server.py');
      if (existsSync(f0Srv)) await copyFile(f0Srv, join(dir, 'f0_server.py')).catch(() => '');
      // 2026-12-20：源码已在的旧安装也要检查/修复 RMVPE（之前这里直接 return，错误的 181MB 模型永远修不好）
      await ensureRmvpe();
      return `换声引擎源码已经在（${dir}），模型要你自己训`;
    }
    try {
      await mkdir(dir, { recursive: true });
      // 1) official source (the zip's top level is DDSP-SVC-6.3/)
      const srcZip = join(home, 'ddsp-svc-63.zip');
      const tmp = join(home, '_svc_unzip');
      await rm(tmp, { recursive: true, force: true });
      await downloadAny(DDSP_SRC_URLS, srcZip);
      await unzip(srcZip, tmp);
      const inner = (await readdir(tmp)).find((n) => existsSync(join(tmp, n, 'ddsp', 'vocoder.py')));
      if (!inner) throw new Error('源码包里没找到 ddsp/vocoder.py');
      await cp(join(tmp, inner), dir, { recursive: true });
      await rm(tmp, { recursive: true, force: true });
      // 2026-12-20：下载的 DDSP 源码解压后校验关键文件（ddsp/vocoder.py）大小+sha256，确保是 6.3 官方正确版本
      if (!verifyFile(join(dir, 'ddsp', 'vocoder.py'), DDSP_VOCODER_SIZE, DDSP_VOCODER_SHA256)) {
        await unlink(srcZip).catch(() => '');
        throw new Error('DDSP-SVC 源码校验失败（ddsp/vocoder.py 大小或 SHA-256 不对）');
      }
      // 桥要用它起引擎（干净安装没有开发机上那份）；旧版没带就补上
      const srv63 = ddsp63ServerPath;
      if (existsSync(srv63)) await copyFile(srv63, join(dir, 'ddsp63_server.py')).catch(() => '');
      const f0Srv = join(dirname(srv63), 'f0_server.py');
      if (existsSync(f0Srv)) await copyFile(f0Srv, join(dir, 'f0_server.py')).catch(() => '');
      await unlink(srcZip).catch(() => '');
      // 2) official three pretrained pieces
      const pre = join(dir, 'pretrain');
      await mkdir(join(pre, 'contentvec'), { recursive: true });
      const cv = join(pre, 'contentvec', 'pytorch_model.bin');
      // 2026-12-20：ContentVec 也按大小+SHA-256 校验（旧坏文件/半截文件重下）
      if (!verifyFile(cv, CONTENTVEC_SIZE, CONTENTVEC_SHA256)) {
        await downloadVerified(CONTENTVEC_URLS, cv, { name: 'ContentVec 语音编码器', size: CONTENTVEC_SIZE, sha256: CONTENTVEC_SHA256 });
      }
      // DDSP 6.3 的 config.yaml 里 encoder_ckpt 写的是 checkpoint_best_legacy_500.pt：
      // 同一个文件多给一个名字（硬链接），桥加载模型时才不报 FileNotFoundError
      const cvAlias = join(pre, 'contentvec', 'checkpoint_best_legacy_500.pt');
      if (existsSync(cv) && !existsSync(cvAlias)) {
        try { await link(cv, cvAlias); } catch { await copyFile(cv, cvAlias).catch(() => ''); }
      }
      // 2026-12-20：RMVPE 用带大小+sha256 校验的 ensureRmvpe（官方 230917 版）
      await ensureRmvpe();
    // 2026-12-20：NSF-HiFiGAN 解码器解压后校验 nsf_hifigan/model 的大小+SHA-256；不对就删掉重下，仍不对就抛错
    {
      const nsfModel = join(pre, 'nsf_hifigan', 'model');
      if (!verifyFile(nsfModel, NSF_MODEL_SIZE, NSF_MODEL_SHA256)) {
        await rm(join(pre, 'nsf_hifigan'), { recursive: true, force: true }).catch(() => '');
        const z = join(home, 'nsf_hifigan.zip');
        await downloadAny(NSF_URLS, z);
        const ntmp = join(home, '_nsf_unzip');
        await rm(ntmp, { recursive: true, force: true });
        await unzip(z, ntmp);
        const ndir = (await readdir(ntmp)).find((n) => existsSync(join(ntmp, n, 'model.ckpt')));
        if (ndir) {
          await mkdir(join(pre, 'nsf_hifigan'), { recursive: true });
          await cp(join(ntmp, ndir), join(pre, 'nsf_hifigan'), { recursive: true });
          await rename(join(pre, 'nsf_hifigan', 'model.ckpt'), join(pre, 'nsf_hifigan', 'model'));
        }
        await rm(ntmp, { recursive: true, force: true });
        await unlink(z).catch(() => '');
        if (!verifyFile(nsfModel, NSF_MODEL_SIZE, NSF_MODEL_SHA256)) throw new Error('NSF-HiFiGAN 解码器校验失败（大小或 SHA-256 不对）');
      }
    }
      // 3) our service script (interface contract with the bridge unchanged)
      const srv = ddspServerPath;
      if (existsSync(srv)) await copyFile(srv, join(dir, 'ddsp_server.py'));
      const one = preprocessOnePath;
      if (existsSync(one)) await copyFile(one, join(dir, 'preprocess_one.py'));
      // 4) service dependencies (torch/librosa already exist in the learning environment, don't install again)
      const env = process.env;
      const probe = await run(python, ['-c', 'import fastapi, uvicorn, multipart, torchcrepe, torchfcpe, pyworld, parselmouth, soundfile, resampy, sklearn, transformers, yaml, yt_dlp, natsort'], env).then(() => true, () => false);
      if (!probe) {
        await run(uv, ['pip', 'install', '--python', python, 'fastapi', 'uvicorn', 'python-multipart', 'torchcrepe', 'torchfcpe', 'pyworld', 'praat-parselmouth', 'soundfile', 'resampy', 'scikit-learn', 'transformers', 'PyYAML', 'yt-dlp', 'natsort', '--index-url', TSINGHUA], env);
      }
      // 5) the source imports (which means the pretrained paths are right)
      await run(python, ['-c', 'import ddsp.vocoder, reflow.vocoder'], { ...env, cwd: dir, PYTHONPATH: dir });
      return `DDSP-SVC 6.3 引擎（${dir}）：源码 + 官方预训练 + 我们的 ddsp_server.py；音色模型要你自己训`;
    } catch (err) {
      return { state: 'skipped', detail: `没装成：${(err as Error).message.slice(-220)}（不影响学歌，只是没换成你唱的音色）` };
    }
  }
