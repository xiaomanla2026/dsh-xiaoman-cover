/** Lyrics/timing route resolution shared by Studio (no class state). */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ASR_CLI_NAME } from '../setup';
import type { ToolPaths } from '../paths';

export interface AsrRoute {
  route: 'qwen' | 'whisper-cpp' | 'faster-whisper';
  cli?: string;
  model?: string;
  aligner?: string;
  missing: string[];
}

/** which route lyrics/timing currently take: qwen (default) / whisper.cpp / faster-whisper, with missing files listed */
export function resolveAsrRoute(p: Partial<ToolPaths>, setupRoot: string): AsrRoute {
  const asrBase = p.installDir?.trim() ? join(p.installDir.trim(), 'asr') : join(setupRoot, '..', 'asr');
  const asr = (name: string) => join(asrBase, name);
  const cli = p.asrCli?.trim() || asr(ASR_CLI_NAME);
  const model = p.asrModel?.trim() || asr('qwen3-asr-1.7b-q8_0.gguf');
  const aligner = p.asrAligner?.trim() || asr('qwen3-forced-aligner-0.6b-q8_0.gguf');
  const missing = [cli, model, aligner].filter((f) => !existsSync(f));
  if (!missing.length) return { route: 'qwen', cli, model, aligner, missing };
  const wcli = p.whisperCli?.trim();
  const wggml = p.whisperGgml?.trim();
  if (wcli && wggml && existsSync(wcli) && existsSync(wggml)) return { route: 'whisper-cpp', missing };
  return { route: 'faster-whisper', missing };
}
