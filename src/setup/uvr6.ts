/** UVR6 / pitch-backend runtime helpers extracted from Setup (context passed explicitly, no class state). */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  TSINGHUA, TORCH, TORCH_AMD, AMD_FLAVOR, AMD_INDEX, AMD_MIRROR,
  type Gpu, type Uvr6ModelInfo, type Uvr6ModelUse,
} from './constants';
import { run, amdChannel } from './runtime';

export async function ensurePitchBackendCtx(ctx: { python: string; uv: string; home: string }, name: string): Promise<void> {
  const needs: Record<string, Array<{ mod: string; pkg: string }>> = {
    swiftf0: [{ mod: 'swift_f0', pkg: 'swift-f0' }],
    pesto: [{ mod: 'pesto', pkg: 'pesto-pitch' }],
    'pitchy-sing': [{ mod: 'onnxruntime', pkg: 'onnxruntime' }],
    // 三裁判 F0：SwiftF0 + Pitchy-Sing + PESTO；模型文件由货架的 pitchy-sing 条目下载
    judge: [{ mod: 'swift_f0', pkg: 'swift-f0' }, { mod: 'pesto', pkg: 'pesto-pitch' }, { mod: 'onnxruntime', pkg: 'onnxruntime' }],
  };
  const list = needs[name] ?? [];
  if (!list.length) return;
  const env = { ...process.env, cwd: join(ctx.home, 'svc') };
  const missing: string[] = [];
  for (const it of list) {
    const has = await run(ctx.python, ['-c', `import ${it.mod}`], env).then(() => true, () => false);
    if (!has) missing.push(it.pkg);
  }
  if (!missing.length) return;
  if (!existsSync(ctx.uv) || !existsSync(ctx.python)) throw new Error('换声引擎还没装好：先在设置页点「一键准备」');
  await run(ctx.uv, ['pip', 'install', '--python', ctx.python, ...missing, '--index-url', TSINGHUA], env);
}

/** Slim UVR6 (bundled 21MB source) reuses the engine venv's Python/torch/ROCm. Its additional runtime deps are small. */
export async function ensureUvr6RuntimeCtx(ctx: { python: string; uv: string; home: string; ensureGpu: () => Promise<Gpu | null> }): Promise<void> {
  const env = { ...process.env, cwd: join(ctx.home, 'svc') };
  if (!existsSync(ctx.uv) || !existsSync(ctx.python)) throw new Error('学歌环境还没装好：先在设置页点「一键准备」');
  // One process + importlib.util.find_spec: avoids importing torch/onnx twice just to switch a dropdown.
  const probe = await run(ctx.python, ['-c', "import importlib.util as u, json; print(json.dumps([m for m in ['natsort','samplerate','onnx','onnx2pytorch','torchvision'] if u.find_spec(m) is None]))"], env);
  let missing: string[] = [];
  try { missing = JSON.parse((probe.trim().split(/\r?\n/).pop() || '[]')) as string[]; }
  catch { missing = await Promise.all(['natsort', 'samplerate', 'onnx', 'onnx2pytorch', 'torchvision'].map(async (m) => (await run(ctx.python, ['-c', `import ${m}`], env).then(() => true, () => false)) ? '' : m)).then((x) => x.filter(Boolean)); }
  const small = missing.filter((m) => m !== 'torchvision');
  if (small.length) await run(ctx.uv, ['pip', 'install', '--python', ctx.python, ...small, '--index-url', TSINGHUA], env);
  if (!missing.includes('torchvision')) return;
  const gpu = await ctx.ensureGpu();
  if (gpu?.vendor === 'amd') {
    const tv = `torchvision==0.25.0+${AMD_FLAVOR}`;
    const base = ['pip', 'install', '--python', ctx.python, tv, `torch==${TORCH_AMD}+${AMD_FLAVOR}`, `torchaudio==${TORCH_AMD}+${AMD_FLAVOR}`];
    const chan = amdChannel(gpu.name);
    try {
      await run(ctx.uv, [...base, '--index-url', `${AMD_MIRROR}/${chan}/`, '--extra-index-url', TSINGHUA, '--index-strategy', 'unsafe-best-match'], env);
    } catch {
      await run(ctx.uv, [...base, '--index-url', AMD_INDEX, '--extra-index-url', TSINGHUA, '--index-strategy', 'unsafe-best-match'], env);
    }
  } else {
    const flavor = gpu?.vendor === 'nvidia' ? (Number(gpu.driver.split('.')[0]) >= 570 ? 'cu128' : 'cu126') : 'cpu';
    await run(ctx.uv, ['pip', 'install', '--python', ctx.python, 'torchvision', `torch==${TORCH}+${flavor}`, `torchaudio==${TORCH}+${flavor}`, '--index-url', `https://download.pytorch.org/whl/${flavor}`], env);
  }
}

export function parseUvr6ModelList(out: string): Uvr6ModelInfo[] {
  const list: Uvr6ModelInfo[] = [];
  const sections: Record<string, string> = { 'VR Arc': 'vr', 'MDX-Net': 'mdx', 'Demucs': 'demucs', 'Apollo': 'mdx' };
  let method = '';
  for (const line of out.split(/\r?\n/)) {
    const m = /^(VR Arc|MDX-Net|Demucs|Apollo)\s*\(\d+\):/.exec(line.trim());
    if (m) { method = sections[m[1]] || ''; continue; }
    if (!method || !/^\s+\S/.test(line)) continue;
    const name = line.trim().replace(/\s+\[(known|needs setup)\]$/, '');
    if (name) {
      const low = name.toLowerCase();
      const use: Uvr6ModelUse = /dereverb|de-?echo|reverb/.test(low) ? 'dereverb'
        : /karaoke|kara/.test(low) ? 'karaoke'
          : /denoise|de-noise/.test(low) ? 'other' : 'separate';
      list.push({ name, method, use });
    }
  }
  return list;
}

/** Read-only probe: are the small extra Python modules UVR6 needs already importable? Never installs anything. */
export async function probeUvr6RuntimeCtx(ctx: { python: string; home: string }): Promise<boolean> {
  if (!existsSync(ctx.python)) return false;
  const env = { ...process.env, cwd: join(ctx.home, 'svc') };
  try {
    const probe = await run(ctx.python, ['-c', "import importlib.util as u, json; print(json.dumps([m for m in ['natsort','samplerate','onnx','onnx2pytorch','torchvision'] if u.find_spec(m) is None]))"], env);
    const missing = JSON.parse((probe.trim().split(/\r?\n/).pop() || '[]')) as string[];
    return Array.isArray(missing) && missing.length === 0;
  } catch {
    return false;
  }
}

/** Models currently readable by UVR6's list-models (bundled source + engine venv). Root is passed from setup.ts so its ../assets path stays unchanged. */
export async function listUvr6ModelsCtx(ctx: { python: string; home: string; root: string }, modelsDir: string): Promise<Uvr6ModelInfo[]> {
  if (!existsSync(join(ctx.root, 'uvr6', 'cli.py')) || !existsSync(ctx.python)) return [];
  const env = { ...process.env, cwd: join(ctx.home, 'svc'), PYTHONPATH: ctx.root };
  const out = await run(ctx.python, ['-m', 'uvr6.cli', ...(modelsDir ? ['--models-dir', modelsDir] : []), 'list-models'], env);
  return parseUvr6ModelList(out);
}
