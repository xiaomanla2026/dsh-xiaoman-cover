#!/usr/bin/env python3
"""把一条干声换成小满的音色 —— 走我们自己的换声桥（DDSP-SVC 6.3），不走上游的 Applio/RVC。

为什么这么改：上游第 8 步写死了 Applio/RVC，而这里现役的是 DDSP-SVC 6.3
(exp/xiaoman63/model_3000.pt)。svc-bridge(127.0.0.1:9881) 已经把它包成
Applio/RVC 兼容的 HTTP 接口，所以这一层只做"转成 multipart 发过去、收回 wav"。

只收桥真正要的 --input/--output/--key；换声模型由桥自己管，这里不传。
"""

import argparse
import json
import os
import sys
import urllib.request
import uuid

# 桥地址：默认本机 9881；设置里填了「换声桥地址」就会通过 DSH_SING_SVC 覆盖
SVC = (os.environ.get("DSH_SING_SVC") or "http://127.0.0.1:9881").rstrip("/") + "/convert"

ap = argparse.ArgumentParser()
ap.add_argument("--input", required=True); ap.add_argument("--output", required=True)
ap.add_argument("--key", type=int, default=0)
args = ap.parse_args()


def post_multipart(url, fields, file_field, filename, payload, timeout=1800):
    boundary = "----svc" + uuid.uuid4().hex
    body = bytearray()
    for k, v in fields.items():
        body += f"--{boundary}\r\nContent-Disposition: form-data; name=\"{k}\"\r\n\r\n{v}\r\n".encode()
    body += f"--{boundary}\r\nContent-Disposition: form-data; name=\"{file_field}\"; filename=\"{filename}\"\r\n".encode()
    body += b"Content-Type: audio/wav\r\n\r\n" + payload + b"\r\n"
    body += f"--{boundary}--\r\n".encode()
    req = urllib.request.Request(url, data=bytes(body), method="POST")
    req.add_header("Content-Type", f"multipart/form-data; boundary={boundary}")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


with open(args.input, "rb") as fh:
    raw = fh.read()

# 桥要的字段名是 file / pitch（见 bridge/server.mjs /convert），不是 Applio 那套 sample/fPitchChange
engine = "dsvc"
try:
    audio = post_multipart(SVC, {"pitch": str(int(args.key))}, "file", "input.wav", raw)
except Exception as exc:  # 桥没起 / 超时 / 5xx：降级成不换声
    # 零配置可用：没有桥就直接用分离出的主唱，学歌照常完成，只是唱的是原唱音色
    sys.stderr.write("换声桥不可用（" + str(exc) + "），本次不换声，直接用分离出的主唱\n")
    audio = raw
    engine = "passthrough"

if len(audio) < 1000:
    sys.stderr.write("换声输出不像 wav: " + audio[:200].decode("utf-8", "replace") + "\n")
    sys.exit(2)

with open(args.output, "wb") as fh:
    fh.write(audio)

print(json.dumps({"ok": True, "bytes": len(audio), "engine": engine, "key": args.key}))
