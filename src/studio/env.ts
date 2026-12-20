/** Build the child-process environment for the learning pipeline (pure helper). */
import { join } from 'node:path';
import type { ToolPaths } from '../paths';

export interface ProcessEnvInput {
  paths: Partial<ToolPaths>;
  dataDir: string;
  setupRoot: string;
  svc: string;
  token: string;
  managed: boolean;
}

export function buildProcessEnv({ paths, dataDir, setupRoot, svc, token, managed }: ProcessEnvInput): Record<string, string> {
  const clean = (e: NodeJS.ProcessEnv): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(e)) if (typeof v === 'string') out[k] = v;
    return out;
  };
  // voice-conversion bridge address: the python side (svc_convert.py / edit_worker.py) reads this env var, default 9881
  // 桥可能从 9881 往后让过端口：给 python 的地址要跟桥实际监听的一致
  // which route lyrics take: if whisper.cpp is filled in use it (Vulkan works on AMD cards), otherwise faster-whisper
  const wcli = paths.whisperCli?.trim();
  const wggml = paths.whisperGgml?.trim();
  // lyrics/timing: if the Qwen trio is filled in, hand it to audio.cpp (fast); otherwise look under the data directory convention, falling back to whisper
  const acli = paths.asrCli?.trim();
  const amodel = paths.asrModel?.trim();
  const aalign = paths.asrAligner?.trim();
  const baseEnv = {
    ...process.env,
    PYTHONUTF8: '1',
    PYTHONIOENCODING: 'utf-8',
    ...(svc ? { DSH_SING_SVC: svc } : {}),
    ...(token ? { DSH_SING_SVC_TOKEN: token } : {}),
    ...(wcli && wggml ? { DSH_SING_WHISPER_CLI: wcli, DSH_SING_WHISPER_GGML: wggml } : {}),
    ...(acli ? { DSH_SING_ASR_CLI: acli } : {}),
    ...(amodel ? { DSH_SING_ASR_MODEL: amodel } : {}),
    ...(aalign ? { DSH_SING_ALIGNER: aalign } : {}),
  };
  if (!managed) return clean(baseEnv);
  const sep = process.platform === 'win32' ? ';' : ':';
  // 2026-12-01: the child process must know the plugin's own data directory, otherwise the default ASR/whisper paths in prepare.py point at ~/.dsh
  return clean({ ...baseEnv, XIAOMAN_SING_HOME: dataDir, KMP_DUPLICATE_LIB_OK: 'TRUE', HF_HUB_OFFLINE: '1', PATH: `${join(setupRoot, 'bin')}${sep}${process.env.PATH ?? ''}` });
}
