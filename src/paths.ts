/**
 * Shared toolchain path types. Kept out of the entry `index.ts` so config/recipe/studio modules can
 * describe their inputs without a type-only import back into the entry (which creates false cycles).
 *
 * Local toolchain paths. This pipeline hard-codes several absolute paths for the author's machine by default; on another machine only change these settings, no code changes needed.
 * Empty = use bundled / local defaults: when empty the plugin tells you exactly which item is missing instead of crashing.
 */
export interface ToolPaths {
  /** MSST-GUI's python (used for separation, vocal extraction and dereverb) */
  msstPython: string;
  /** MSST-GUI root directory (where inference.py lives) */
  msstHome: string;
  /** launcher script; empty = the bundled assets/sing/run_msst.py */
  msstEntry: string;
  /** six-stem separation config and weights */
  logicCfg: string;
  logicCkpt: string;
  /** vocal extraction config and weights */
  karaCfg: string;
  karaCkpt: string;
  /** dereverb config and weights */
  dereverbCfg: string;
  dereverbCkpt: string;
  /** Diffusion-SVC bridge address; empty = http://127.0.0.1:9881 */
  svcUrl: string;
  /** timbre model used by the bridge (a .pt trained by ourselves); empty = the bridge's own default */
  svcCkpt: string;
  /** Vulkan build of whisper.cpp's whisper-cli.exe: AMD cards rely on it for lyrics; empty = use faster-whisper (NVIDIA only) */
  whisperCli: string;
  /** whisper.cpp model (ggml-large-v3.bin etc.), must be filled together with whisperCli */
  whisperGgml: string;
  /** audio.cpp's audiocpp_cli.exe (Qwen3-ASR for lyrics + Qwen3-ForcedAligner for timing, faster than whisper); empty = <data dir>/asr/audiocpp_cli.exe */
  asrCli: string;
  /** Qwen3-ASR gguf (lyrics); empty = <data dir>/asr/qwen3-asr-1.7b-q8_0.gguf */
  asrModel: string;
  /** Qwen3-ForcedAligner gguf (timing); empty = <data dir>/asr/qwen3-forced-aligner-0.6b-q8_0.gguf */
  asrAligner: string;
  /** where shelf models are downloaded/read; empty = <data dir>/models (changing it needs a DSH restart) */
  modelsDir: string;
  /** where one-click prepare puts the big things (msst code+weights, asr set); empty = the data directory */
  installDir: string;
  /** UVR6's headless CLI (UVR_CLI.exe); empty = auto-detect standard install path */
  uvr6Cli: string;
  /** UVR6 / UVR5 models folder; empty = UVR6's own models folder */
  uvr6ModelsDir: string;
}
