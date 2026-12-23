# -*- coding: utf-8 -*-
"""2026-12-23 Batch 46：song.json 跨进程安全更新（文件锁 + 唯一临时文件原子替换）。

主流程（prepare.py）、后台补歌词（--lyrics-only）、修音保存重唱（edit_worker.py save）、/lyrics-fill 可能在不同进程里
同时读改写 song.json；以前没有锁、edit_worker.save 还是非原子 write_text → 互相覆盖（keyShift 丢 / 新歌词被覆盖 / 读到半截 JSON）。
"""
from __future__ import annotations

import json
import os
import time
from contextlib import contextmanager
from pathlib import Path


@contextmanager
def song_lock(song_file, timeout: float = 30.0):
    lp = str(song_file) + ".lock"
    t0 = time.time()
    while True:
        try:
            fd = os.open(lp, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            os.close(fd)
            break
        except FileExistsError:
            try:
                if time.time() - os.path.getmtime(lp) > 180:
                    os.remove(lp)
                    continue
            except OSError:
                pass
            if time.time() - t0 > timeout:
                raise TimeoutError("song.json 正被另一个进程写入（等锁超时）")
            time.sleep(0.05)
    try:
        yield
    finally:
        try:
            os.remove(lp)
        except OSError:
            pass


def write_song_atomic(song_file, data) -> None:
    p = Path(song_file)
    tmp = p.with_name(p.name + f".tmp-{os.getpid()}-{time.time_ns()}")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False)
        f.flush()
        try:
            os.fsync(f.fileno())
        except OSError:
            pass
    last = None
    for _ in range(20):
        try:
            os.replace(tmp, p)
            return
        except PermissionError as e:  # 播放器/后端短暂持有文件时重试
            last = e
            time.sleep(0.05)
    try:
        os.replace(tmp, p)
    except Exception:
        try:
            os.remove(tmp)
        except OSError:
            pass
        raise (last or RuntimeError("替换 song.json 失败"))


def update_song(song_file, mutator, timeout: float = 30.0):
    """加锁 → 重新读最新 song.json → mutator(song) 就地改（或返回新 dict）→ 原子写回。返回写回后的 dict。"""
    with song_lock(song_file, timeout):
        data = json.loads(Path(song_file).read_text(encoding="utf-8"))
        res = mutator(data)
        if isinstance(res, dict):
            data = res
        write_song_atomic(song_file, data)
        return data
