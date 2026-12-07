# bridge —— 换声桥（默认引擎：官方 DDSP-SVC 6.3）

小满的歌（dsh-xiaoman-cover）学歌的最后一步「把唱的人换成你的音色」，不是插件自己跑的，而是 POST 给本机一个 HTTP 服务。这里就是那个桥（Node 常驻 + Python 引擎），零 npm 依赖。

## 它是什么

- `server.mjs` —— Node 常驻进程，监听 `127.0.0.1:9881`，提供：
  - `POST /convert`：multipart，字段 `file`（干声 wav）+ `pitch`（整首升几个半音）+ 可选 `f0`（base64 float32，修音页改好的逐音音高）
  - `POST /f0`：multipart，字段 `file`，返回 `{"rate": 86.13, "f0": base64}`
  - `POST /reload`：JSON `{"ckpt": "…/model_xxxx.pt"}`，换音色模型（杀掉旧引擎、用新模型后台预热）。插件里「路径 → 换声模型 → 换上」就是打这个，不用重启桥
  - `GET /health`：`{"ready":true,"engine":"ddsp63","ckpt":"…","engineWarm":false}`；没配 `DSVC_HOME` 也能起，这时它只当转发器（把 `/convert` 转给 `ENGINE` 地址上已有的服务）
- `ddsp_server.py` —— **默认引擎**：包住官方 DDSP-SVC 6.3（`github.com/yxlllc/DDSP-SVC` 的 `6.3` 分支），FastAPI，监听 6844；第一次请求时拉起来，闲置 5 分钟自动退出释放显存
- `dsvc_server.py` —— 老路线（CNChTu/Diffusion-SVC + Flask），兼容保留

## 准备

**一键准备就够**：插件第 8 步会把官方 6.3 源码 + 官方预训练三件套（contentvec 378MB / rmvpe 337MB / nsf_hifigan 53MB）装到 `<数据目录>/svc/`，第 9 步把桥起起来，不用手装。

手动（自己已有 DDSP-SVC 6.3 项目）：

1. 官方 6.3：`git clone -b 6.3 https://github.com/yxlllc/DDSP-SVC`，按它 README 放好 `pretrain/contentvec/pytorch_model.bin`、`pretrain/rmvpe/model.pt`、`pretrain/nsf_hifigan/model`
2. 把本目录的 `ddsp_server.py` 拷到项目根
3. **你自己的音色模型**（`.pt`，官方 6.3 流程训的，见 `INSTALL.md` 第 9 节）。我们的不给：那是真人声音训出来的，公开等于声音克隆
4. Python 3.10 / 3.11 + torch + librosa + torchcrepe + torchfcpe + fastapi + uvicorn

## 起

```bash
set DSVC_HOME=D:/DDSP-SVC
set DSVC_PY=D:/DDSP-SVC/venv/Scripts/python.exe
set DSVC_CKPT=D:/DDSP-SVC/exp/myvoice/model_10000.pt
node server.mjs
```

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `PORT` | 9881 | 桥的端口，插件设置里的 `paths.svcUrl` 要跟它一致 |
| `SVC_HOME` | 脚本所在目录 | `work/` 和两个日志写这里 |
| `DSVC_HOME` | 无 | 引擎项目根目录；不设就只当转发器 |
| `DSVC_PY` | `python` | 跑 `ddsp_server.py` 的解释器 |
| `DSVC_CKPT` | `exp/default/model_0.pt` | 音色模型路径 |
| `DSVC_PORT` | 6844 | 引擎端口，一般不用改 |
| `SVC_IDLE_MS` | 300000 | 闲置多久停引擎 |

## 自检

```bash
TOKEN=$(cat token)
curl -H "x-svc-token: $TOKEN" http://127.0.0.1:9881/health
# {"ready":true,"engine":"ddsp63","ckpt":"…","engineWarm":false}
```

`token` 文件在同目录，由插件首次启动时生成；不带 `x-svc-token` 的请求会被 401 拒绝。`/health` 也建议带，好排查有没有被别的东西占了端口。

`engineWarm:false` 是正常的，模型还没加载；第一次 `/convert` 会把它拉起来。

## 用别的引擎

只要实现 `POST /convert`（multipart：`file` + `pitch`，回 wav 字节）和 `POST /f0`，就能把 `svcUrl` 指过去，插件不管你后面是 RVC、So-VITS 还是别的。

## 不做桥会怎样

插件在桥连不上时会自动降级：**不换声，直接用分离出的主唱出歌**。你能正常学会、播放、修音，只是唱的是原唱的音色。
