/** Individual optional/runtime installers extracted from Setup; each receives explicit paths (no `this`). */
import { chmodSync, existsSync, readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { copyFile, cp, link, mkdir, readdir, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  ASR_CLI_NAME, AUDIOCPP_URLS, AUDIOCPP_SHA256, AUDIOCPP_SIZE, ASR_MODELS, PRETRAIN_PACKS, pretrainUrls,
  OPENTUNE_REPO, OPENTUNE_REPO_INTL, OPENTUNE_FILES, SEP_MODELS,
  VOICE_MODEL_SIZE, VOICE_MODEL_SHA256, VOICE_CONFIG_SIZE, VOICE_CONFIG_SHA256,
  type StepState,
} from './constants';
import { downloadAny, downloadTo, downloadVerified, run, verifyFile } from './runtime';

export type InstallResult = string | { detail: string; state: StepState };

/** Default voice (小满): download into voices/xiaoman-dsvc; hard-link to the engine's exp dir so it works without training. */
export async function installDefaultVoice(home: string): Promise<InstallResult> {
  const expDir = join(home, 'svc', 'exp', 'xiaoman-dsvc');
  const voiceDir = join(home, 'voices', 'xiaoman-dsvc');
  const model = join(expDir, 'model.pth');
  const voiceModel = join(voiceDir, 'model.pth');
  if (existsSync(voiceModel) && existsSync(join(voiceDir, 'voice.json'))) return '默认音色已经在（小满）';
  try {
    await mkdir(expDir, { recursive: true });
    await mkdir(voiceDir, { recursive: true });
    const base = 'https://modelscope.cn/api/v1/models/xiaomanla2026/xiaoman-voice/repo?Revision=master&FilePath=';
    const baseIntl = 'https://modelscope.ai/api/v1/models/xiaomanla2026/xiaoman-voice/repo?Revision=master&FilePath=';
    // 2026-12-20：默认音色模型/配置也强制校验大小 + SHA-256（坏文件/半截文件删掉换下一个源重下）
    if (!verifyFile(model, VOICE_MODEL_SIZE, VOICE_MODEL_SHA256)) {
      await downloadVerified([base + 'model_3000.pt', baseIntl + 'model_3000.pt'], model, { name: '默认音色模型 model_3000.pt', size: VOICE_MODEL_SIZE, sha256: VOICE_MODEL_SHA256 });
    }
    const voiceCfg = join(expDir, 'config.yaml');
    if (!verifyFile(voiceCfg, VOICE_CONFIG_SIZE, VOICE_CONFIG_SHA256)) {
      await downloadVerified([base + 'config.yaml', baseIntl + 'config.yaml'], voiceCfg, { name: '默认音色配置 config.yaml', size: VOICE_CONFIG_SIZE, sha256: VOICE_CONFIG_SHA256 });
    }
    if (!existsSync(voiceModel)) { try { await link(model, voiceModel); } catch { await copyFile(model, voiceModel); } }
    if (!existsSync(join(voiceDir, 'voice.json'))) await writeFile(join(voiceDir, 'voice.json'), JSON.stringify({ name: '小满（DDSP-SVC 6.3 · 3000 步）', addedAt: Date.now() }, null, 2));
    return '默认音色装好了（小满）';
  } catch (e) {
    return { detail: '默认音色没下下来（' + (e as Error).message + '），可以之后在「她的声音」里自己导入', state: 'skipped' };
  }
}

export async function installOpenTune(home: string): Promise<InstallResult> {
  if (process.platform !== 'win32') return { detail: 'OpenTune 只提供 Windows 版本，这台机器跳过', state: 'skipped' };
  const dir = join(home, 'opentune');
  const exe = join(dir, 'OpenTune.exe');
  if (verifyFile(exe, OPENTUNE_FILES[0].size, OPENTUNE_FILES[0].sha256)) return '已经装好了';
  await mkdir(dir, { recursive: true });
  let done = 0;
  for (const f of OPENTUNE_FILES) {
    const dest = join(dir, f.name);
    if (verifyFile(dest, f.size, f.sha256)) { done++; continue; }
    const url = OPENTUNE_REPO + encodeURIComponent(f.name);
    await downloadAny([url, OPENTUNE_REPO_INTL + encodeURIComponent(f.name)], dest);
    if (!verifyFile(dest, f.size, f.sha256)) throw new Error(`${f.name} 校验没过（大小或 sha256 不对），删掉重下`);
    done++;
  }
  return `装好了 ${done} 个文件：${dir}`;
}

const pretrainSizeOk = (path: string, size: number) => {
  try { return Math.abs(statSync(path).size - size) <= 64 * 1024; } catch { return false; }
};
export function pretrainStateFor(home: string): Array<{ id: string; size: number; ready: boolean }> {
  const dir = join(home, 'svc', 'pretrain');
  return PRETRAIN_PACKS.map((p) => ({ id: p.id, size: p.size, ready: pretrainSizeOk(join(dir, `${p.id}.pt`), p.size) }));
}

const pretrainInflight = new Map<string, Promise<InstallResult>>();
export function installPretrain(home: string, id = 'ddsp6.3_6x512_10x2048'): Promise<InstallResult> {
  const key = home + '|' + id;
  const old = pretrainInflight.get(key);
  if (old) return old;
  const p = installPretrainOnce(home, id).finally(() => pretrainInflight.delete(key));
  pretrainInflight.set(key, p);
  return p;
}

async function installPretrainOnce(home: string, id: string): Promise<InstallResult> {
  const pack = PRETRAIN_PACKS.find((p) => p.id === id);
  if (!pack) return { detail: `不认识的底模：${id}`, state: 'skipped' };
  const svc = join(home, 'svc');
  if (!existsSync(join(svc, 'ddsp', 'vocoder.py'))) return { detail: '换声引擎没装，底模先跳过（学歌不受影响）', state: 'skipped' };
  const dir = join(svc, 'pretrain');
  const dest = join(dir, `${pack.id}.pt`);
  if (pretrainSizeOk(dest, pack.size)) return `${pack.id} 已经在了`;
  // 2026-12-19: .sf_dlc 不是普通 tar/zip，而是 SVCFusion 启动器的 DLC 包：
  // torch.load 得到 { files: { 'model_0.pt': {...}, 'config.yaml': ..., 'meta.yaml': ... }, meta }。
  // 旧逻辑用 tar 解包找 data.pkl（只有 45KB）去比 1GB 大小，永远失败；改用学歌环境的 torch 取出内层 model_0.pt 另存为 .pt。
  const py = process.platform === 'win32' ? join(home, 'engine', 'venv', 'Scripts', 'python.exe') : join(home, 'engine', 'venv', 'bin', 'python');
  if (!existsSync(py)) return { detail: '底模要先装好学歌环境（PyTorch）再装；可以再点一次一键准备', state: 'failed' };
  // corrupt/truncated leftover must be removed so the new copy can validate cleanly
  await rm(dest, { force: true }).catch(() => '');
  await mkdir(dir, { recursive: true });
  const tag = `${process.pid}-${Date.now()}`;
  const zip = join(home, `${pack.id}.${tag}.sf_dlc`);
  const staged = dest + `.part-${tag}`;
  try {
    await downloadAny(pretrainUrls(pack.id), zip);
    const zsz = statSync(zip).size;
    if (Math.abs(zsz - pack.size) > 64 * 1024) throw new Error(`底模包大小不对（${zsz} / ${pack.size}），可能下载不完整`);
    const code = 'import sys, torch; d = torch.load(sys.argv[1], map_location="cpu", weights_only=False); torch.save(d["files"]["model_0.pt"], sys.argv[2])';
    await run(py, ['-c', code, zip, staged], process.env);
    // verify size before replacing the final path; write via unique temp then rename
    const sz = statSync(staged).size;
    if (Math.abs(sz - pack.size) > 64 * 1024) throw new Error(`底模解包大小不对（${sz} / ${pack.size}），可能下载不完整`);
    await rm(dest, { force: true }).catch(() => '');
    await rename(staged, dest);
    return '底模就位（DDSP 6.3 2048×10，约 1 GB）：以后训练从它起，不从零训';
  } catch (e) {
    return { detail: `底模没下成或校验失败：${String((e as Error).message || e).slice(-240)}`, state: 'failed' };
  } finally {
    await rm(staged, { force: true }).catch(() => '');
    await unlink(zip).catch(() => '');
  }
}

/** Lyrics component: audio.cpp's Vulkan package + two Qwen ggufs. Failure degrades to whisper. */
export async function installAsr(home: string, opts: { dir?: string }, asrPaths?: () => { cli: string; model: string; aligner: string }): Promise<InstallResult> {
  const dir = opts.dir?.trim() ? join(opts.dir.trim(), 'asr') : join(home, 'asr');
  const set = asrPaths?.();
  if (set && existsSync(set.cli) && existsSync(set.model) && existsSync(set.aligner)) {
    return '设置里已经配好听词路径，不用再下';
  }
  const exe = join(dir, ASR_CLI_NAME);
  const models = ASR_MODELS.map((m) => ({ ...m, to: join(dir, m.name) }));
  const ok = existsSync(exe) && models.every((m) => verifyFile(m.to, m.size, m.sha256));
  if (ok) return '听词组件已经装好（Qwen3-ASR）';
  try {
    await mkdir(dir, { recursive: true });
    if (!existsSync(exe)) {
      const archive = join(home, process.platform === 'win32' ? 'audiocpp.zip' : 'audiocpp.tar.gz');
      await downloadAny(AUDIOCPP_URLS, archive);
      // 2026-12-20：运行包来自自建镜像/第三方代理，解压前必须校验字节数与官方 SHA-256（不符就删掉重试，防止被替换/半截文件）
      const gotSize = existsSync(archive) ? statSync(archive).size : 0;
      const gotSha = gotSize ? createHash('sha256').update(readFileSync(archive)).digest('hex') : '';
      if (gotSize !== AUDIOCPP_SIZE || gotSha !== AUDIOCPP_SHA256) {
        await rm(archive, { force: true }).catch(() => '');
        throw new Error(`AudioCPP 运行包校验不通过（大小 ${gotSize} / 期望 ${AUDIOCPP_SIZE}）`);
      }
      if (process.platform === 'win32') {
        await run('powershell', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${archive}' -DestinationPath '${dir}' -Force`], process.env);
      } else {
        await run('tar', ['xzf', archive, '-C', dir], process.env);
        chmodSync(exe, 0o755);
      }
      await unlink(archive).catch(() => '');
      if (!existsSync(exe)) throw new Error(`压缩包里没找到 ${ASR_CLI_NAME}`);
    }
    for (const m of models) {
      if (verifyFile(m.to, m.size, m.sha256)) continue;
      // 2026-12-20：ASR 的 GGUF 模型下载后校验大小 + SHA-256，不对换镜像/报错（不再只比大小）
      await downloadVerified(m.urls, m.to, { name: m.name, size: m.size, sha256: m.sha256 });
    }
    return 'Qwen3-ASR 1.7B + ForcedAligner 0.6B + audio.cpp（听词/对时间走 GPU）';
  } catch (err) {
    return { state: 'skipped', detail: `没装成：${(err as Error).message.slice(-200)}（不影响学歌，会回落 whisper）` };
  }
}

/** Copy MSST inference code and download its three weight/config sets when the recipe wants the six-stem route. */
export async function installSep(home: string, engineSrc: string, opts: { weights?: boolean; dir?: string } = {}, sepTarget?: () => string): Promise<InstallResult> {
  const wantWeights = opts.weights !== false;
  const picked = opts.dir?.trim();
  const userDir = sepTarget?.()?.trim() ?? '';
  const dir = picked ? join(picked, 'msst') : join(home, 'msst');
  const useUserDir = !picked && !!userDir && userDir !== dir;
  const pretrain = join(dir, 'pretrain');
  if (useUserDir && existsSync(join(userDir, 'inference.py')) && existsSync(join(userDir, 'pretrain'))) {
    return `用你自己的 MSST 目录（${userDir}），不重复装`;
  }
  const src = join(engineSrc, '..', 'assets', 'msst');
  // 2026-12-12: 新版插件自带的模型配置（如 frazer）要能补进已装好的数据目录。
  if (existsSync(src)) {
    const cfgSrc = join(src, 'configs');
    const cfgDst = join(dir, 'configs');
    if (existsSync(cfgSrc)) {
      await mkdir(cfgDst, { recursive: true });
      for (const f of await readdir(cfgSrc)) {
        const to = join(cfgDst, f);
        if (!existsSync(to)) await copyFile(join(cfgSrc, f), to).catch(() => '');
      }
    }
  }
  const codeOk = existsSync(join(dir, 'inference.py')) && existsSync(join(dir, 'utils')) && existsSync(join(dir, 'models'));
  const modelsOk = SEP_MODELS.every(
    (m) => verifyFile(join(pretrain, m.name), m.size, m.sha256),
  );
  if (codeOk && (!wantWeights || modelsOk)) return wantWeights ? '分离模型已经装好（分离 + 拆主唱 + 去混响）' : '分离代码已经放好（权重用配方自带的小模型）';
  if (!existsSync(src)) return { state: 'skipped', detail: '插件包里没带 assets/msst，这个版本装不了分离模型' };
  try {
    await mkdir(pretrain, { recursive: true });
    if (!codeOk) await cp(src, dir, { recursive: true, force: true });
    if (!wantWeights) return '分离代码放好（快速/轻量配方只下载小模型，不装六轨那 1.8 GB）';
    for (const m of SEP_MODELS) {
      const to = join(pretrain, m.name);
      if (verifyFile(to, m.size, m.sha256)) continue;
      // 2026-12-20：分离/拆主唱/去混响权重全部按大小 + SHA-256 校验，校验不过换镜像；全失败时报明确错误（prepareError 界面会显示）
      await downloadVerified(m.urls, to, { name: m.name, size: m.size, sha256: m.sha256 });
    }
    return '分离（含六轨）+ 拆主唱 + 去混响（约 4.2 GB，装在数据目录）';
  } catch (err) {
    return { state: 'failed', detail: `分离模型没装成：${(err as Error).message.slice(-200)}（可以重试一键准备）` };
  }
}
