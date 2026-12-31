# -*- coding: utf-8 -*-
"""阶段 2 流水线部件：StageSpec manifest、链校验、默认链与 run_pipeline 编排器。

本模块不依赖具体引擎实现；2A 先锁住 manifest 与编排契约，2B 再把 prepare.py 的各步骤实现迁入 stages/。
"""
from __future__ import annotations

import json
import math
import time
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Callable


@dataclass(frozen=True)
class StageSpec:
    id: str
    name: str
    needs: tuple[str, ...]
    optional: bool
    inputs: tuple[str, ...]
    outputs: tuple[str, ...]
    backends: tuple[str, ...] = ()
    desc: str = ""


STAGES: tuple[StageSpec, ...] = (
    StageSpec("load", "取音频", (), False, ("audio_path",), ("orig", "mix_wav"), (), "读取/裁切原曲为统一格式"),
    StageSpec("separate", "分离人声", ("load",), False, ("orig",), ("vocals", "inst", "sep"), ("msst", "uvr6"), "人声/伴奏分离；MSST 或 UVR6 内部后端"),
    StageSpec("duet", "拆男女声", ("separate",), True, ("vocals",), ("male", "female"), ("msst",), "对唱歌曲：把整条人声按男女声拆成两轨（aufr33）；自动模式判非对唱会回退「拆主唱」"),
    StageSpec("duet2", "第二声部换声", ("convert",), True, ("other",), ("cover2",), ("ddsp63",), "两边都换时对第二轨再去混响→修音→换声"),
    StageSpec("karaoke", "拆主唱", ("separate",), True, ("vocals",), ("lead", "back"), ("msst", "uvr6"), "拆主唱/和声"),
    StageSpec("dereverb", "去混响", ("karaoke",), True, ("lead", "vocals"), ("dry",), ("msst", "uvr6"), "干声去混响"),
    StageSpec("opentune", "OpenTune 修音准", ("convert",), True, ("dry", "cover"), ("tuned_cover",), ("opentune",), "可选 OpenTune 修音（换声后）"),
    StageSpec("lyrics", "对歌词", ("dereverb",), True, ("dry", "orig"), ("lyrics",), ("whisper", "qwen3-asr"), "官方 LRC / ASR 对齐歌词"),
    StageSpec("pitch", "修音高", ("dereverb",), False, ("dry",), ("raw_f0", "target_f0", "pitch_report"), ("pitch_engine",), "独立修音引擎（自动修音 F0 域，原调不移伴奏）+ 质量门禁"),
    StageSpec("convert", "换声", ("dereverb",), False, ("dry", "target_f0", "key"), ("cover",), ("ddsp63",), "只接收最终 F0 的换声引擎"),
    StageSpec("analyze", "节拍/段落/口型", ("convert",), True, ("mix", "cover"), ("rhythm", "sections", "mouth"), (), "节拍、段落、口型分析"),
    StageSpec("mix", "混音", ("convert", "separate"), False, ("cover", "inst", "back"), ("mix_audio",), (), "人声+伴奏+和声混音"),
    StageSpec("denoise", "降噪", ("convert",), True, ("cover",), ("cover_dn",), ("ffmpeg",), "人声降噪后处理"),
    StageSpec("deess", "去齿音", ("convert",), True, ("cover",), ("cover_ds",), ("ffmpeg",), "人声去齿音后处理"),
    StageSpec("enhance", "人声增强", ("convert",), True, ("cover",), ("cover_eq",), ("ffmpeg",), "人声增强后处理"),
    StageSpec("loudnorm", "响度统一", ("mix",), True, ("mix_audio",), ("mix_normalized",), ("ffmpeg",), "成品响度统一"),
)

STAGE_IDS: frozenset[str] = frozenset(s.id for s in STAGES)
REQUIRED_IDS: tuple[str, ...] = ("load", "separate", "pitch", "convert", "mix")
EXECUTION_ORDER: tuple[str, ...] = (
    "load", "separate", "duet", "karaoke", "dereverb", "pitch", "convert", "duet2", "opentune",
    "denoise", "deess", "enhance", "analyze", "mix", "loudnorm", "lyrics",
)


def stage_map() -> dict[str, StageSpec]:
    return {s.id: s for s in STAGES}


def validate_chain(chain: list[str]) -> list[str]:
    """校验步骤 id 与必选步骤；返回原顺序链。needs 作为依赖/顺序元数据，不强制可选步骤存在（兼容 fast 配方）。"""
    ids = list(chain)
    by_id = stage_map()
    unknown = [x for x in ids if x not in by_id]
    if unknown:
        raise ValueError("链路里有不认识的步骤：" + "、".join(unknown))
    missing = [x for x in REQUIRED_IDS if x not in ids]
    if missing:
        raise ValueError("链路缺少必选步骤：" + "、".join(missing))
    return ids


def default_chain(cfg: dict) -> list[str]:
    """没有显式 steps 时的默认链：按配置开关拼出步骤，pitch 始终包含（新修音引擎）。"""
    ch = ["load", "separate"]
    if cfg.get("karaoke"):
        ch.append("karaoke")
    if cfg.get("dereverb"):
        ch.append("dereverb")
    if cfg.get("opentune"):
        ch.append("opentune")
    ch.append("pitch")
    ch += ["convert"]
    ch += ["analyze", "mix", "lyrics"]
    return ch


def order_chain(chain: list[str]) -> list[str]:
    """按实际执行顺序重排（保持配置里允许的步骤集合不变）。"""
    ids = validate_chain(chain)
    rank = {sid: i for i, sid in enumerate(EXECUTION_ORDER)}
    return sorted(ids, key=lambda x: rank.get(x, 999))


# ── 工作流步骤参数（2026-12-20）：与 assets/steps.json 的 params 共用同一份 schema ──
# steps.json 是唯一来源：前端表单、src/stepSchema.ts、prepare.py 校验都读它。
_LEGACY_PARAM_KEYS = frozenset({"separator", "karaoke", "dereverb", "whisperModel"})
_STEP_SCHEMA: dict[str, list[dict]] | None = None


def load_step_schema() -> dict[str, list[dict]]:
    raw = json.loads((Path(__file__).resolve().parent.parent / "steps.json").read_text(encoding="utf-8"))
    return {s["id"]: list(s.get("params") or []) for s in raw["steps"]}


def step_schema() -> dict[str, list[dict]]:
    global _STEP_SCHEMA
    if _STEP_SCHEMA is None:
        _STEP_SCHEMA = load_step_schema()
    return _STEP_SCHEMA


def normalize_step_params(step_id: str, raw) -> dict:
    """按 steps.json 白名单校验、按范围 clamp 一个步骤的参数；返回只含显式设置的值。"""
    by_step = step_schema()
    if step_id not in by_step:
        raise ValueError(f"链路里有不认识的步骤：{step_id}")
    if raw is None:
        return {}
    if not isinstance(raw, dict):
        raise ValueError(f"步骤「{step_id}」的参数要是对象")
    defs = {p["key"]: p for p in by_step[step_id]}
    out: dict = {}
    for key, value in raw.items():
        if key in _LEGACY_PARAM_KEYS:
            continue  # 旧版自定义配方里用来覆盖 cfg 的键，仍由 prepare.main 提升
        spec = defs.get(key)
        if spec is None:
            raise ValueError(f"步骤「{step_id}」没有参数「{key}」")
        typ = spec.get("type")
        if typ == "number":
            if isinstance(value, bool):
                raise ValueError(f"步骤「{step_id}」的参数「{key}」要是数字")
            if isinstance(value, (int, float)):
                v = float(value)
            else:
                try:
                    v = float(str(value).strip())
                except (ValueError, TypeError):
                    raise ValueError(f"步骤「{step_id}」的参数「{key}」要是数字") from None
            if not math.isfinite(v):
                raise ValueError(f"步骤「{step_id}」的参数「{key}」要是有限数字")
            lo, hi = spec.get("min"), spec.get("max")
            if lo is not None and v < lo:
                v = lo
            if hi is not None and v > hi:
                v = hi
            step = spec.get("step")
            integral = (isinstance(value, int) or v == int(v)) and (step is None or float(step).is_integer())
            out[key] = int(v) if integral else v
        elif typ == "switch":
            if not isinstance(value, bool):
                raise ValueError(f"步骤「{step_id}」的参数「{key}」要是 true/false")
            out[key] = value
        elif typ == "select":
            opts = [o.get("value") for o in spec.get("options") or []]
            if value not in opts:
                raise ValueError(f"步骤「{step_id}」的参数「{key}」只能是：{'、'.join(str(o) for o in opts)}")
            out[key] = value
        else:  # text
            out[key] = str(value)
    return out


def collect_step_params(cfg: dict) -> dict[str, dict]:
    """从 cfg.steps[].params 收集并规范化每个步骤的参数；未知键/类型错抛中文 ValueError。"""
    out: dict[str, dict] = {}
    for s in cfg.get("steps") or []:
        if not isinstance(s, dict) or s.get("id") not in step_schema():
            continue
        out[s["id"]] = normalize_step_params(s["id"], s.get("params"))
    return out


def apply_step_params_to_cfg(cfg: dict, params_by_step: dict[str, dict]) -> None:
    """把（已 clamp 的）步骤参数落到 cfg 的兼容键；没设的参数不动旧值。

    与 assets/steps.json 的 params 一一对应：
    load.maxSec → maxSec；pitch.* → pitchParams.tuning.*；
    convert.step/chunkSec/method/tStart → svc.*；mix.* → harmonyMix/accompanimentMix；
    denoise.nf → denoiseNf；deess.intensity → deessIntensity；
    enhance.* → enhanceParams.*；loudnorm.* → loudnormParams.*。
    """
    load = params_by_step.get("load") or {}
    if "maxSec" in load:
        cfg["maxSec"] = load["maxSec"]
    cv = params_by_step.get("convert") or {}
    if any(k in cv for k in ("step", "chunkSec", "method", "tStart")):
        svc = dict(cfg.get("svc") or {})
        for _k in ("step", "chunkSec", "method", "tStart"):
            if _k in cv:
                svc[_k] = cv[_k]
        cfg["svc"] = svc
    mix = params_by_step.get("mix") or {}
    if "harmonyMix" in mix:
        cfg["harmonyMix"] = mix["harmonyMix"]
    if "accompanimentMix" in mix:
        cfg["accompanimentMix"] = mix["accompanimentMix"]
    if "autoAccomp" in mix:
        cfg["autoAccomp"] = bool(mix["autoAccomp"])
    if "accompUnderDb" in mix:
        cfg["accompUnderDb"] = mix["accompUnderDb"]
    pitch = params_by_step.get("pitch") or {}
    if pitch:
        cur = cfg.get("pitchParams") if isinstance(cfg.get("pitchParams"), dict) else {}
        merged = dict(cur)
        tuning = dict(cur.get("tuning") or {})
        tuning.update(pitch)
        merged["tuning"] = tuning
        cfg["pitchParams"] = merged
    post = params_by_step.get("denoise") or {}
    if "nf" in post:
        cfg["denoiseNf"] = post["nf"]
    de = params_by_step.get("deess") or {}
    if "intensity" in de:
        cfg["deessIntensity"] = de["intensity"]
    enh = params_by_step.get("enhance") or {}
    if enh:
        cur = dict(cfg.get("enhanceParams") or {})
        cur.update(enh)
        cfg["enhanceParams"] = cur
    ln = params_by_step.get("loudnorm") or {}
    if ln:
        cur = dict(cfg.get("loudnormParams") or {})
        cur.update(ln)
        cfg["loudnormParams"] = cur


@dataclass
class StageContext:
    cfg: dict
    args: object
    out: Path
    work: Path
    state: dict = field(default_factory=dict)
    artifacts: dict = field(default_factory=dict)
    results: dict = field(default_factory=dict)
    times: dict = field(default_factory=dict)
    emit: Callable[..., None] = field(default=lambda **kw: None)
    # 工作流步骤参数：{step_id: {key: value}}（来自 cfg.steps[].params，已校验/clamp）
    params: dict = field(default_factory=dict)
    # 2026-12-20 M4-2：单节点重跑时，这些步骤即使缓存文件在也强制重算（该节点 + 下游）；不在集合里的上游走缓存
    force: set = field(default_factory=set)


def run_pipeline(ctx: StageContext, chain: list[str],
                 adapters: dict[str, Callable[[StageContext, StageSpec], dict]]) -> dict:
    """按 manifest 顺序执行 adapter；不允许未知/缺必选/缺 adapter；记录结果和耗时。"""
    ids = validate_chain(chain)
    by_id = stage_map()
    if not getattr(ctx, "params", None):
        ctx.params = collect_step_params(ctx.cfg or {})
    results: dict = {}
    for sid in ids:
        spec = by_id[sid]
        fn = adapters.get(sid)
        if fn is None:
            raise RuntimeError(f"没有注册 stage adapter: {sid}")
        ctx.emit(step=sid, state="start")
        t = time.time()
        try:
            data = fn(ctx, spec)
        except Exception as err:
            # 2026-12-20 M4-1：失败的节点也广播一行（任务页据此知道卡在哪一步、原因是什么）
            try:
                ctx.emit(step=sid, state="failed", reason=str(err)[-300:])
            except Exception:
                pass
            raise RuntimeError(f"stage {sid} 失败: {err}") from err
        data = data or {}
        sec = round(time.time() - t, 3)
        ctx.times[sid] = sec
        ctx.results[sid] = data
        results[sid] = data
        if isinstance(data, dict) and data.get("cached") is True:
            ctx.emit(step=sid, state="cached")
        else:
            extra = {k: v for k, v in (data.items() if isinstance(data, dict) else [])
                     if k in ("key", "medianHz", "score", "lines", "bpm")}
            ctx.emit(step=sid, state="done", sec=sec, **extra)
    return results


def dump_manifest() -> dict:
    raw = {"version": 1, "stages": [asdict(s) for s in STAGES]}
    return json.loads(json.dumps(raw, ensure_ascii=False))


if __name__ == "__main__":
    print(json.dumps(dump_manifest(), ensure_ascii=False))


class RunRecorder:
    """2026-12-20 M4-1：把一次学歌的节点运行态记成字典（写 out/workflow-run.json）。

    事件来自 run_pipeline 的 emit（以及 prepare 的 chain/error/done）：
      chain start → 初始化每个节点 waiting；某节点 start → running；done/cached/skipped → 终态 + sec；
      failed → 记原因；error failed → 把还在 running 的节点标 failed 并带上原因；done done → ok=True + total。
    其它事件（log/report/warning，或 gate/quality 这类阶段内部事件）不改变节点表。
    """

    def __init__(self, meta: dict | None = None):
        self.run: dict = {
            "format": 1,
            "startedAt": int(time.time() * 1000),
            "endedAt": None,
            "ok": False,
            "chain": [],
            "nodes": {},
            "total": None,
        }
        if meta:
            self.run.update(meta)

    def on_event(self, ev: dict) -> None:
        step, state = ev.get("step"), ev.get("state")
        now = int(time.time() * 1000)
        r = self.run
        if step == "chain" and state == "start":
            r["chain"] = [str(x) for x in (ev.get("steps") or [])]
            for sid in r["chain"]:
                r["nodes"].setdefault(sid, {"state": "waiting"})
            return
        if step in r["nodes"] and state in ("start", "done", "cached", "skipped", "failed"):
            n = r["nodes"][step]
            if state == "start":
                n["state"] = "running"
                n["startedAt"] = now
                n.pop("reason", None)
                n.pop("sec", None)
            elif state in ("done", "cached", "skipped"):
                n["state"] = state
                n["endedAt"] = now
                if ev.get("sec") is not None:
                    n["sec"] = ev.get("sec")
            elif state == "failed":
                n["state"] = "failed"
                n["endedAt"] = now
                n["reason"] = str(ev.get("reason") or "")[:400]
            return
        if step == "error" and state == "failed":
            reason = str(ev.get("reason") or "")[:400]
            for sid in r["chain"]:
                n = r["nodes"].get(sid)
                if n and n.get("state") == "running":
                    n["state"] = "failed"
                    n["endedAt"] = now
                    n["reason"] = n.get("reason") or reason
                    break
            return
        if step == "done" and state == "done":
            r["ok"] = True
            r["total"] = ev.get("total")
            r["endedAt"] = now

    def finish(self, ok: bool | None = None) -> dict:
        r = self.run
        if ok is not None:
            r["ok"] = bool(ok)
        if r.get("endedAt") is None:
            r["endedAt"] = int(time.time() * 1000)
        return r
