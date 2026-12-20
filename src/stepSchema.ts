/**
 * 工作流步骤参数 schema（2026-12-20）。
 * 唯一来源是 assets/steps.json 的 group / params：前端表单、recipe.ts 参数校验、prepare.py 校验都读它，
 * 新增参数只改 steps.json 一处，不在 UI 里硬编码第二套。
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export type StepParamType = 'number' | 'switch' | 'select' | 'text';
export type StepParamValue = string | number | boolean;

export interface StepParamOption {
  value: string;
  label: string;
}

export interface StepParamDef {
  key: string;
  label: string;
  type: StepParamType;
  default: StepParamValue;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  options?: StepParamOption[];
  desc?: string;
  /** true = 缺省时跟随配方/配置（例如换声步数：推荐 50、快速 25），schema default 仅作说明 */
  inherit?: boolean;
}

export interface StepSchema {
  id: string;
  name: string;
  needs: string[];
  optional: boolean;
  inputs: string[];
  outputs: string[];
  backends: string[];
  desc: string;
  group: string;
  params: StepParamDef[];
}

const raw = JSON.parse(
  readFileSync(fileURLToPath(new URL('../assets/steps.json', import.meta.url)), 'utf8'),
) as { steps: StepSchema[] };

export const STEP_SCHEMAS: StepSchema[] = raw.steps.map((s) => ({
  ...s,
  needs: s.needs ?? [],
  inputs: s.inputs ?? [],
  outputs: s.outputs ?? [],
  backends: s.backends ?? [],
  group: s.group ?? 'output',
  params: (s.params ?? []).map((p) => ({ ...p })),
}));

export const STEP_SCHEMA_BY_ID: Record<string, StepSchema> = Object.fromEntries(
  STEP_SCHEMAS.map((s) => [s.id, s]),
);
