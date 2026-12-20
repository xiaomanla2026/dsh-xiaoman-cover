/** Pure helpers: compare the UVR6 plan with models UVR6's list-models can actually read. No IO. */
import type { Uvr6ModelInfo } from '../setup/constants';

export interface Uvr6PlanLike {
  model: string; method: string;
  karaokeModel: string; karaokeMethod: string;
  dereverbModel: string; dereverbMethod: string;
  ensembleModels: string[];
}

export interface Uvr6Requirement {
  key: 'ensemble' | 'separate' | 'karaoke' | 'dereverb';
  label: string;
  name: string;
  method: string;
}

export interface Uvr6CatalogModel { id: string; name?: string; uvr6Model?: string; bytes?: number }

const ARCH_METHOD: Record<string, string> = { 'MDX-Net': 'mdx', 'VR Arc': 'vr', 'Demucs': 'demucs', 'Apollo': 'mdx' };

/** case / extension / punctuation insensitive (voc_fv7.ckpt == voc_fv7; MB-Roformer-Kim == mbroformerkim) */
export function normUvr6Name(name: string): string {
  return String(name ?? '')
    .trim()
    .toLowerCase()
    .replace(/\.(ckpt|pth|pt|onnx|safetensors|bin)$/i, '')
    .replace(/[^a-z0-9]+/g, '');
}

/** parse/validate "Arch: model name" tags; invalid entries are ignored (mirrors normalizeUvr6Ensemble's accepted arches) */
function parseEnsemble(tags: string[]): Uvr6Requirement[] {
  const out: Uvr6Requirement[] = [];
  for (const raw of tags ?? []) {
    const s = String(raw ?? '').trim();
    const i = s.indexOf(':');
    if (i <= 0) continue;
    const arch = s.slice(0, i).trim();
    const name = s.slice(i + 1).trim();
    const method = ARCH_METHOD[arch];
    if (!method || !name) continue;
    out.push({ key: 'ensemble', label: '合奏分离', name, method });
  }
  const seen = new Set<string>();
  return out.filter((r) => {
    const k = r.method + '|' + normUvr6Name(r.name);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** what the UVR6 plan actually needs for this recipe: main separation (ensemble when >=2 valid) + karaoke/dereverb if the recipe uses them */
export function uvr6Requirements(plan: Uvr6PlanLike, use: { karaoke?: string | null; dereverb?: string | null }): Uvr6Requirement[] {
  const out: Uvr6Requirement[] = [];
  const ens = parseEnsemble(plan.ensembleModels ?? []);
  if (ens.length >= 2) out.push(...ens);
  else out.push({ key: 'separate', label: '人声/伴奏分离', name: plan.model, method: plan.method });
  if (use.karaoke) out.push({ key: 'karaoke', label: '拆主唱', name: plan.karaokeModel, method: plan.karaokeMethod });
  if (use.dereverb) out.push({ key: 'dereverb', label: '去混响', name: plan.dereverbModel, method: plan.dereverbMethod });
  return out.filter((r) => !!normUvr6Name(r.name));
}

/** installed comes from setup.listUvr6Models() (names shown by `uvr6.cli list-models`). method must agree when both known. */
export function isUvr6Installed(req: Uvr6Requirement, installed: Uvr6ModelInfo[]): boolean {
  const n = normUvr6Name(req.name);
  const m = String(req.method || '').toLowerCase();
  return (installed ?? []).some((x) => normUvr6Name(x.name) === n && (!m || !x.method || String(x.method).toLowerCase() === m));
}

/** map an UVR6 requirement name back to the catalog entry (for shelf.download during prepare) */
export function findUvr6CatalogModel<T extends Uvr6CatalogModel>(catalog: { models: T[] }, name: string): T | undefined {
  const n = normUvr6Name(name);
  if (!n) return undefined;
  return (catalog.models ?? []).find((m) => !!m.uvr6Model && normUvr6Name(m.uvr6Model) === n);
}
