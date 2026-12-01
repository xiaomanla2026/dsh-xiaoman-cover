/**
 * Runtime shared by the plugin itself (index.ts) and the AI tools (agent.ts): the plugin puts these in at startup, the tools read them from here.
 * At bundle time the two entries share this one module (esbuild splitting), so it's the same instance.
 */

import type { Bili } from './bili';
import type { Learner } from './learner';
import type { Library } from './library';
import type { Studio } from './studio';
import type { EditOp } from './editor';
import type { PitchDoc } from './pitchdesk';

/** commands for the web page: play = play this song; edited = 大肥鱼 changed this song's pitch (refresh the pitch page if open, swap in the new version if playing) */
export type PlayerAction = 'play' | 'edited' | 'pause' | 'resume' | 'stop' | 'next' | 'prev' | 'seek' | 'volume';
export interface PlayerCommand { id: number; type: PlayerAction; songId?: string; value?: number }

/** pitch editing: read a song's pitch, re-sing the whole song with the edits applied (put in by the plugin index.ts, used by the AI tools) */
export interface PitchService {
  open(id: string): Promise<PitchDoc>;
  save(id: string, ops: EditOp[], key: number): Promise<{ sec: number }>;
}

export const runtime: {
  ready: Promise<void> | null;
  studio: Studio | null;
  learner: Learner | null;
  library: Library | null;
  bili: Bili | null;
  pitch: PitchService | null;
  /** command for the web player (when she says "play this song"), fetched together with the learning status when the page polls */
  commands: PlayerCommand[];
} = { ready: null, studio: null, learner: null, library: null, bili: null, pitch: null, commands: [] };

/** only resolves after the plugin has put learner etc. into runtime (the AI tools plugin may start before the plugin itself) */
let markStarted: () => void = () => {};
export const started = new Promise<void>((resolve) => { markStarted = resolve; });
export function setStarted(): void { markStarted(); }

let nextCommand = 1;
export function pushCommand(cmd: Omit<PlayerCommand, 'id'>): void {
  runtime.commands.push({ ...cmd, id: nextCommand++ });
  if (runtime.commands.length > 20) runtime.commands.splice(0, runtime.commands.length - 20);
}
