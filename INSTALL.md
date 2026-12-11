# 装起来

这个插件不是拿来就能跑的 npm 包：它调用**你本机**的模型来分离、识别、换声。这份文档把要自备的东西、要填的路径和自检方法写清楚。

如果你只是想让 DSH 帮你装，直接把本文件丢给它，让它一条条来。

---

## 0. 先看自己够不够

| 项目 | 要求 |
| --- | --- |
| 系统 | Windows 10/11（本机路径都是 Windows 写法）；Linux 理论可行但要自己改路径 |
| 显卡 | 学歌 8GB 起可跑，推荐 ≥12GB（分离/换声/训练都要显存）；作者在 RX 7900 XTX（ROCm）和 RTX 5090 上都跑过；没有独显也能跑，分离和认词会慢十几倍 |
| 磁盘 | **空余 ≥ 20GB**（权重 + 环境约 15–20GB，不含你自己的歌） |
| 内存 | 建议 ≥32GB（换声引擎用完就退，不常驻；训练时 24GB 卡显存峰值约 16GB） |
| Python | 3.10 或 3.11，装 torch（CUDA 版或 ROCm 版，跟着显卡走） |
| DSH | 能装插件版本的桌面版 |

### 0.1 装之前先看这张总账：一共要下什么

按顺序装，每一项都标了多大、放哪、从哪拿。**装之前先确认网络能到 GitHub / HuggingFace / ModelScope**（国内访问不了就挂代理）。

| # | 东西 | 大小 | 放哪 | 从哪拿 | 硬件/耗时 |
| --- | --- | --- | --- | --- | --- |
| 1 | 插件本体（本仓库） | 约 2MB | `D:/dsh-xiaoman-cover` | 本仓库 | 随装随有 |
| 2 | 分离三件套：推理代码 + 三个权重 + 三个配置 | 代码 1MB（自带）+ 权重 **1.8GB** | `<数据目录>/msst/` | 「一键准备」自动下（HF / hf-mirror）；手动见第 1 节 | 需独立显卡，显存 ≥8GB |
| 5 | **听词 + 对时间**：Qwen3-ASR 1.7B + ForcedAligner 0.6B + audio.cpp | **3.6GB**（模型）+ 87MB（程序） | `<数据目录>/asr/` | 「一键准备」自动下；手动见第 2 节；没有就回落 whisper | 有显卡走 GPU，没显卡走 CPU |
| 6 | 学歌环境（插件自建 venv） | 约 4GB（torch 3GB + 依赖） | `<数据目录>/engine/` | 页面「一键准备」自动装 | 10–20 分钟 |
| 7 | **换声引擎**：官方 DDSP-SVC 6.3 源码 + 官方预训练（contentvec / rmvpe / nsf_hifigan） | **约 770MB** | `<数据目录>/svc/` | 「一键准备」自动下；手动见第 3 节 | 训练和换声都吃显卡，没显卡也能跑但慢 |
| 8 | 换声桥（本仓库 `bridge/`）+ 它跑在学歌环境里 | 桥约 1MB | `<数据目录>/bridge/` | 「一键准备」自动摆好并起起来；手动见第 3 节 | 跟换声引擎同一台机器 |
| 9 | 你自己的音色模型 | 100–210MB | 引擎的 `DSVC_CKPT` 指向 | 自己训（第 9 节）；用别人的注意授权 | 换声时吃显存 |

> **合计：约 11–16GB 磁盘、下载 15–30 分钟（看网速）**，装环境再 20–40 分钟。全程不用改仓库代码，路径都留空走默认。

### 0.2 装之前的检查清单

- [ ] **独立显卡（NVIDIA 或 AMD）**——集显 / 纯 CPU 不推荐装：分离一首歌要几个小时
- [ ] 磁盘有空余 15GB；路径不含中文和空格
- [ ] 显卡驱动装好（N 卡 `nvidia-smi` 能跑；A 卡驱动装到最新）
- [ ] 能访问 GitHub、HuggingFace、ModelScope（或备好代理）
- [ ] 听词组件「一键准备」会自动装（第 2 节，约 3.7GB）；不想装就跳过，插件会自动回落 whisper
- [ ] 换声桥「一键准备」会自动架（第 3 节）；引擎和音色模型要自己有
- [ ] 分离三件套「一键准备」会自动装（第 1 节，约 1.8GB）；没显卡就别装了
- [ ] DSH 至少打开过一次，知道 profile 目录在哪（`~/.dsh/profiles/desktop`）


---

## 1. 人声分离、拆主唱、去混响：一键准备自动装

> **不用自己装 MSST-GUI**。「学歌设置 → 一键准备」会把这套自动装到 `<数据目录>/msst/`：
> - 推理代码（约 1MB，插件包里自带，来自 [MSST-GUI 仓库](https://github.com/AliceNavigator/Music-Source-Separation-Training-GUI)，MIT）
> - 三个权重（约 1.8GB：六轨 699MB + 拆主唱 frazer 195MB + 去混响 913MB，国内走 hf-mirror，HF 直链备用）
> - 三个配置文件（也自带）
>
> 装完直接学歌，没有要你手动放的东西，`paths` 留空就走默认。装不上（网不通、空间不够）只标「失败」，可以重试，不影响其他步骤。

### 1.1 没有独立显卡：不推荐装

分离、训练都吃显卡。**集显或纯 CPU 机器：一首歌分离要几个小时**，这套插件整体不推荐装（学歌、换声、播放能跑，但都很慢）。

- **NVIDIA**：一键准备自动装 CUDA 版 torch（cu128 / cu126），开箱即用
- **AMD**：一键准备会自动装 AMD 官方的 **ROCm 版 torch**（`2.10.0+rocm7.13`，Python 3.11 轮子）：先走国内镜像 NJU（实测 24MB/s，14 秒装完），不行回退 [repo.amd.com](https://repo.amd.com/rocm/whl-multi-arch/) 官方源。实测 7900 XTX 分离 30 秒音频用 17 秒（CPU 要 7.5 分钟）。
  > 版本别乱升：`torch 2.11+rocm10.1` 跑 MSST 的 bs_roformer 会报 `hipErrorInvalidValue`，所以插件锁的是 2.10.0。想手动升级的话见 [AMD 官方 Windows 安装文档](https://rocm.docs.amd.com/projects/radeon-ryzen/en/latest/docs/install/installrad/windows/install-pytorch.html)。

### 1.2 用自己的 MSST-GUI（可选）

已经装了 MSST-GUI、环境能跑 torch 的，可以在「学歌设置 → 高级设置 → 路径」里填：
- **MSST python** = 你环境里的 `python.exe`
- **MSST 目录** = 有 `inference.py` 的目录
- **六轨配置 / 六轨权重 / 拆主唱配置 / 拆主唱权重 / 去混响配置 / 去混响权重**（留空则用数据目录里的）

权重和配置的来源如下（只有手动装才需要）：

| 用途 | 文件名 | 大小 | 放哪 | 从哪拿 |
| --- | --- | --- | --- | --- |
| 六轨分离 | `logic_roformer.pt` | 699MB | `<MSST>/pretrain/` | HuggingFace [`ChenTechnology/logic_bsroformer`](https://huggingface.co/ChenTechnology/logic_bsroformer)（直链 `/resolve/main/logic_roformer.pt`） |
| 拆主唱（新链路） | `bs_roformer_karaoke_frazer_becruily.ckpt` | 195MB | `<MSST>/pretrain/` | HuggingFace [`becruily/bs-roformer-karaoke`](https://huggingface.co/becruily/bs-roformer-karaoke) |
| 拆主唱（老安装兼容） | `mel_band_roformer_karaoke_becruily.ckpt` | 1.72GB | `<MSST>/pretrain/` | HuggingFace [`becruily/mel-band-roformer-karaoke`](https://huggingface.co/becruily/mel-band-roformer-karaoke) |
| 去混响 | `dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt` | 913MB | `<MSST>/pretrain/` | HuggingFace [`anvuew/dereverb_mel_band_roformer`](https://huggingface.co/anvuew/dereverb_mel_band_roformer) |
| 配置 | `logic_pro_config_v1.yaml` | 几 KB | `<MSST>/configs/` | [直链](https://huggingface.co/ChenTechnology/logic_bsroformer/resolve/main/logic_pro_config_v1.yaml) |
| 配置 | `config_karaoke_frazer_becruily.yaml` | 几 KB | `<MSST>/configs/` | [直链](https://huggingface.co/becruily/bs-roformer-karaoke/resolve/main/config_karaoke_frazer_becruily.yaml) |
| 配置（老安装兼容） | `config_karaoke_becruily.yaml` | 几 KB | `<MSST>/configs/` | [直链](https://huggingface.co/becruily/mel-band-roformer-karaoke/resolve/main/config_karaoke_becruily.yaml) |
| 配置 | `dereverb_mel_band_roformer_anvuew.yaml` | 几 KB | `<MSST>/configs/` | [直链](https://huggingface.co/anvuew/dereverb_mel_band_roformer/resolve/main/dereverb_mel_band_roformer_anvuew.yaml) |

> 文件名就是 MSST-GUI 模型列表里的原名，直接按名字找。去混响务必用 **fp32** 那份（913MB）；fp16 的 456MB 版本在部分显卡上会出杂音。

分离用的启动脚本在 `assets/sing/run_msst.py`：它负责找到 `inference.py` 并切好工作目录，**不用改**，插件会自动用它。

## 2. 听词、对时间：Qwen3-ASR + Qwen3-ForcedAligner（推荐）

> **「一键准备」会自动装**：在「学歌设置 → 一键准备」里，插件会从 audio.cpp 官方 release 下 Windows Vulkan 包（87MB，N/A/I 卡通吃），再从 HuggingFace 下两个 gguf（合计 3.6GB），解压到 `<数据目录>/asr/`。装不上（网不通、空间不够）只标「跳过」，学歌自动回落 whisper，不会卡住。装完显示「听词组件已经装好」就是走了最快那条。下面是想自己动手或排查时的说明。

学歌时要干两件事：**听出这首歌在唱什么词**，再把词**对到唱的位置**。默认走 audio.cpp 的 Qwen 组合，比 whisper 快、中文更稳：

| 干什么 | 文件 | 大小 | 后端 |
| --- | --- | --- | --- |
| 听词 | `qwen3-asr-1.7b-q8_0.gguf` | 2.47GB | audio.cpp 的 `--task asr --family qwen3_asr` |
| 对时间 | `qwen3-forced-aligner-0.6b-q8_0.gguf` | 0.6GB | audio.cpp 的 `--task align --family qwen3_forced_aligner` |
| 跑模型 | `audiocpp_cli.exe`（audio.cpp ≥0.9.4，官方 v0.9.6 包够用） | 87MB（含 dll） | `--backend best` 自动挑 cuda / vulkan / cpu |

**放哪**（三件套放同一个目录，插件按名字认）：

```
<数据目录>/asr/audiocpp_cli.exe
<数据目录>/asr/qwen3-asr-1.7b-q8_0.gguf
<数据目录>/asr/qwen3-forced-aligner-0.6b-q8_0.gguf
```

数据目录默认 `C:/Users/<你>/.dsh/dsh-xiaoman-cover`（可用环境变量 `DSH_SING_HOME` 改）。不想放这里也行，在「学歌设置 → 高级设置 → 路径」里填三项：**ASR 程序 / ASR 模型 / 对时间模型**（对应 `paths.asrCli` / `paths.asrModel` / `paths.asrAligner`）。

**从哪拿**：

1. **audio.cpp**：开源项目（本机是 0.9.4，`audiocpp_cli --version` 能看到版本和启用的后端）。Windows 要自己编：`cmake -DGGML_VULKAN=ON`（A/I 卡）或 `-DGGML_CUDA=ON`（N 卡），或 `-DGGML_CPU=ON` 只走 CPU。编完把 `audiocpp_cli.exe` 和同目录的 dll 一起拷过来。
2. **两个 gguf**：官方在 HuggingFace 的 [`audio-cpp/audio.cpp-gguf`](https://huggingface.co/audio-cpp/audio.cpp-gguf)（`Qwen3-ASR-1.7B-GGUF/qwen3-asr-1.7b-q8_0.gguf` = 2.47GB、`Qwen3-ForcedAligner-0.6B-GGUF/qwen3-forced-aligner-0.6b-q8_0.gguf` = 1.14GB）。HF 慢就用 `hf-mirror.com` 同一路径。大小时刻对得上就对了。
3. 先自己验一下（把 `某个.wav` 换成任意一段人声）：

```
audiocpp_cli.exe --task asr --family qwen3_asr --model qwen3-asr-1.7b-q8_0.gguf --backend best --audio 某个.wav
```

看到 `text_output=...` 就是通了；没有显卡就自动走 cpu，慢但能跑。

> **没有这三件套也能学**：插件会按顺序回落——先用 qwen3 对齐，不行用 whisper.cpp（要填路径），再不行用 faster-whisper（要自己装，见 2.1；一键准备不装它）。所以别人只装插件、不装 audio.cpp 也能跑，只是慢一些。

### 2.1 回落路线：whisper（可选）

**最慢兜底**：`faster-whisper` 不在一键准备里（它装的是 2.2 的 audio.cpp + Qwen3-ASR，快得多）。要用这条，自己 `pip install faster-whisper`，把 `faster-whisper` 格式的 `model.bin` 放成 `<数据目录>/models/whisper-large-v3/model.bin`（**大小要正好 3,087,284,237 字节**，插件按大小认）。在侧栏「学歌设置 → 模型」里点下载也行（ModelScope）。A 卡走 CPU，认一首歌要十几分钟。

**快一点（A/I 卡）**：用 [whisper.cpp](https://github.com/ggerganov/whisper.cpp) 的 **Vulkan 后端**。官方 releases 不发 Windows 二进制，用社区按 v1.9.4 源码（`cmake -DGGML_VULKAN=ON`）编好的包：[phonology024/babelscribe v0.6.1](https://github.com/phonology024/babelscribe/releases/tag/v0.6.1) → `whisper-cli-windows-x64-vulkan.zip`（33,775,896 字节）。下模型 [ggml-large-v3.bin](https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3.bin)（约 3.1GB，和上面 faster-whisper 的 `model.bin` **不是同一个文件**，别互相替代）。然后在「学歌设置 → 高级设置 → 路径」填 **Whisper 程序** = `whisper-cli.exe`、**Whisper 模型** = `ggml-large-v3.bin`，两个都填才生效。

### 2.2 实测（作者机器 7900 XTX，30 秒音频）

| 路线 | 用时 | 备注 |
| --- | --- | --- |
| Qwen3-ASR 1.7B 听词 | 4.8 秒 | 一次调用一个词表，整首按比例 |
| Qwen3-ForcedAligner 对时间 | 1.2 秒 | 有官方词时最准 |
| whisper.cpp large-v3 | 7.1 秒 | 老路线，兜底用 |


## 3. 换声：一个 SVC 桥 + 官方 DDSP-SVC 6.3 引擎

插件不直接跑换声模型，而是 POST 给一个**本机 HTTP 服务**。

- 默认地址 `http://127.0.0.1:9881`，接口 `POST /convert`（multipart：`file` + `pitch`），另有 `POST /f0` 测音高
- **引擎不用你手装**：一键准备第 8 步会把官方 **DDSP-SVC 6.3**（`github.com/yxlllc/DDSP-SVC` 的 `6.3` 分支，不是 SVC Fusion 魔改版）源码 + 官方预训练三件套（contentvec 378MB / rmvpe 337MB / nsf_hifigan 53MB）摆到 `<数据目录>/svc/`，再把我们的 `ddsp_server.py` 放进去
- **一键准备第 9 步会把桥架好**：把本仓库的 `bridge/`（零依赖）摆到 `<数据目录>/bridge/` 并用 Node 起起来。没配 `DSVC_HOME` 也起得来，这时它只当转发器（把 `/convert` 转给 `ENGINE` 地址上已有的服务）
- 引擎默认起在 `127.0.0.1:6844`，模型由 `DSVC_CKPT` 指定（见第 9 节）；桥和引擎都可以在设置里改地址
- 你要用 RVC、So-VITS、Diffusion-SVC 都行，只要把这套接口实现出来；细节见 [`bridge/README.md`](bridge/README.md)

> **模型结构要和引擎一致**。官方 6.3 训出来的模型只能在官方 6.3 引擎上用；SVC Fusion 那种整合包自带的 6.3 是改过结构（generator 多 `noise_convs`/`m_source`）的，互相加载会报 `Missing key(s): "source_conv.weight"`。这也是我们不用整合包、改走官方 6.3 的原因——别人照着第 9 节训，天然能跑。

> 换声模型**不在本仓库里**。她的音色是真人声音训出来的，公开仓库放它等于公开声音克隆；请用你自己的声音模型。
>
> **没有桥也能用**：桥连不上时插件会自动降级，不换声、直接用分离出的主唱出歌，学歌和播放都不受影响，只是唱的是原唱音色。
>
> **连音色模型都没有也能学**：没导入声音时换声那步直接跳过，出来是分离出的原唱；导入之后学的歌才会换成你的音色。
>
> 想自己训一个音色模型：见[第 9 节](#9-训练自己的音色换声那一步的模型)。

## 4. 把插件装进 DSH

两种方式，选一种。

**A. link（开发时推荐）**

```bash
cd D:/dsh-xiaoman-cover       # ← 换成你自己放它的目录
npm install          # 只装 devDependencies，用来构建
npm run build        # 产出 lib/index.js、lib/agent.js、lib/client.js
```

然后在 DSH 的 profile 目录（`~/.dsh/profiles/desktop`）里，把 package.json 和 bundles 都指向**那个目录**：

```bash
# package.json 的 dependencies 加一行（路径和你 npm run build 的目录一致）
"dsh-xiaoman-cover": "link:<你 clone 的目录>"   # 例：link:D:/dsh-xiaoman-cover，必须和上面 cd 的目录一致
# dsh.profile.bundles 数组里加一项
"dsh-xiaoman-cover"
```

**B. 直接从仓库装**

```bash
git clone https://github.com/xiaomanla2026/dsh-xiaoman-cover.git D:/dsh-xiaoman-cover   # ← 换成你自己的目录
cd D:/dsh-xiaoman-cover && npm install && npm run build
```

装完**重启 DSH**（设置里换插件后必须重启），侧栏会出现「小满的歌」。

### 4.1 学歌链路可自定义（2026-11-30 起）

学歌是 10 个步骤串成的链路，默认走「推荐链路」。想加一步、减一步，在 `~/.dsh/dsh-xiaoman-cover/settings.json` 的 `recipe.custom.steps` 里写数组：

```json
{
  "recipe": {
    "id": "custom",
    "custom": {
      "separate": "sep-polarformer",
      "karaoke": "kara-becruily",
      "dereverb": null,
      "lyrics": "whisper-large-v3",
      "pitch": true,
      "key": "auto",
      "steps": [{ "id": "load" }, { "id": "separate" }, { "id": "convert" }, { "id": "mix" }]
    }
  }
}
```

- 步骤 id 见仓库 `assets/steps.json`：load（取音频）/ separate（分离）/ karaoke（拆主唱）/ dereverb（去混响）/ lyrics（对歌词）/ pitch（修音高）/ key（定调）/ convert（换声）/ analyze（节拍口型）/ mix（混音）
- **必选**：separate、key、convert、mix；缺了会在开工前报中文错误
- 少一步 = 不跑那一步（上面例子里没写 karaoke/dereverb/lyrics/pitch/analyze，就都不跑）
- 多一步 = 把已登记的步骤加进去（步骤顺序按依赖排，乱序会在运行时报错）
- **不写 `steps` 就用推荐链路**，旧配置完全不用改
- 想加一个**全新的**步骤（比如去齿音）：在 `assets/steps.json` 登记 → 在 `assets/sing/prepare.py` 里加处理 → `npm run build`。源码开放，按自己机器改就行

## 5. 填路径

装完重启 DSH 后，打开侧栏「小满的歌 → 学歌设置 → 高级设置」，最下面有一块「路径」：十三项都能直接填，点「保存路径」立刻生效。

不想用界面也行：直接编辑 `~/.dsh/dsh-xiaoman-cover/settings.json`（没有就新建），加一个 `paths` 对象：

```json
{
  "paths": {
    "msstPython": "D:/MSST-GUI/env/python.exe",
    "msstHome": "D:/MSST-GUI",
    "msstEntry": "",
    "logicCfg": "D:/MSST-GUI/configs/logic_pro_config_v1.yaml",
    "logicCkpt": "D:/MSST-GUI/pretrain/logic_roformer.pt",
    "karaCfg": "D:/MSST-GUI/configs/config_karaoke_becruily.yaml",
    "karaCkpt": "D:/MSST-GUI/pretrain/mel_band_roformer_karaoke_becruily.ckpt",
    "dereverbCfg": "D:/MSST-GUI/configs/dereverb_mel_band_roformer_anvuew.yaml",
    "dereverbCkpt": "D:/MSST-GUI/pretrain/dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt",
    "svcUrl": "http://127.0.0.1:9881",
    "asrCli": "D:/audio.cpp/audiocpp_cli.exe",
    "asrModel": "D:/audio.cpp/qwen3-asr-1.7b-q8_0.gguf",
    "asrAligner": "D:/audio.cpp/qwen3-forced-aligner-0.6b-q8_0.gguf"
  }
}
```

- **分离相关的六项**（`msstPython` / `msstHome` / 三个权重 / 三个配置）**留空 = 用「一键准备」装在数据目录里的那份**；只有想换成自己的 MSST-GUI 才填（见第 1.2 节）
- `msstEntry` 留空 = 用包里自带的 `assets/sing/run_msst.py`
- 分离/换声相关项**留空 = 用「一键准备」装在数据目录里的那份**，不会指向作者机器；只有想换成自己的 MSST-GUI 才填（见第 1.2 节）；`asrCli/asrModel/asrAligner` 留空 = 按 `<数据目录>/asr/` 约定找，找不到就回落 whisper
- 环境变量优先级更高：`DSH_SING_HOME`（数据目录）、`DSH_SING_SVC`（换声桥地址）、`DSH_SING_ASR_CLI` / `DSH_SING_ASR_MODEL` / `DSH_SING_ALIGNER`（听词三件套）、`DSH_SING_WHISPER_CLI` / `DSH_SING_WHISPER_GGML`（whisper.cpp）
- 在界面里保存立刻生效；**手改 json 才要重启 DSH**（`settings.json` 启动时读一次，之后以内存里的为准）

## 6. 装学歌环境（在页面点一下）

插件不共用你电脑上的 Python：它自己建一个独立环境，装在 `<数据目录>/engine`（里面有 `venv/`、`code/`、`uv.exe`、`ready.json`），删掉插件也不污染系统。

打开侧栏「小满的歌 → 学歌设置」，点**一键准备**（缺什么它自己补，不用选），它会依次做：

1. 看显卡（`nvidia-smi`，没 N 卡就按 CPU 装）
2. 装 `uv`、用它装 Python 3.11
3. 建独立 venv
4. 装 PyTorch（cu126 / cu128 / cpu，约 3GB）
5. 装其余依赖（清华 PyPI）
6. 把仓库里的 `engine/`（工具代码）拷进环境
7. 装分离模型（第 1 节）：推理代码 + 三个权重（约 1.8GB），网不通只标「失败」，可重试
8. 装听词组件（第 2 节）：audio.cpp 的 Vulkan 包 + Qwen3-ASR + ForcedAligner，约 3.6GB。网不通或没空间只标「跳过」，不影响学歌
9. 架换声桥（第 3 节）：把 `bridge/` 摆到 `<数据目录>/bridge/` 并起起来；桥已经在跑就跳过
10. 装换声引擎（第 3 节）：官方 DDSP-SVC 6.3 源码 + 官方预训练（约 770MB）到 `<数据目录>/svc/`，再补 fastapi 等 Python 包、验 `import ddsp.vocoder`。装不上只标「跳过」，不影响学歌
11. 自检：导入一遍、看 CUDA 能不能用

全程约 25–50 分钟（分离 1.8GB + 听词 3.6GB + 引擎 0.8GB 看网速），每一步的状态页面上都能看，失败会停在具体哪一步，可以直接重试那一项。

> **显卡分路**：一键准备给 NVIDIA 装 CUDA 版（cu128/cu126）、给 AMD 装 ROCm 版（`2.10.0+rocm7.13`，见 1.1）、没独显装 CPU 版。分离、修音、换声都跑这个环境。训练音色模型用的是另一个 venv（第 9.2 节），A 卡要训练得先给它换 ROCm 版 torch。

## 7. 自检

1. 重启后问 DSH「唱歌插件怎么样了」，它应该报「学歌：准备好了」和歌库数量
2. 学一首**30 秒左右的短歌**试链路：歌库页点「本地文件」填音频路径（断网也能学），或问 DSH 用 B 站 BV 号
3. 看 `~/.dsh/dsh-xiaoman-cover/jobs.json`：状态应是 `done`，不是 `failed`
4. 学完在侧栏「小满的歌」里能播放、能打开修音页
5. 看听词走的是哪条：问 DSH「唱歌插件怎么样了」，状态里的 `asr.route` 会是 `qwen`（最快）/ `whisper-cpp` / `faster-whisper`（兜底）；`asr.missing` 列出没找到的文件。想让它走 `qwen`，按第 2 节把三件套放进数据目录的 `asr/` 下再重启

## 8. 常见报错

| 现象 | 原因 |
| --- | --- |
| `找不到 MSST 的 python` | 一键准备还没装分离模型（第 6 节第 7 步）；或者你填了 `paths.msstPython` 但指错 |
| `找不到 MSST 目录` | 分离模型没装（一键准备第 7 步）；或 `paths.msstHome` 填成了子目录 |
| 学歌 3 分钟一点没动 | 换声桥没起（`svcUrl` 那个端口没监听） |
| 学完歌词全是错的 | whisper 权重没配好，认成了别的歌；装第 2 节的 Qwen 三件套更稳 |
| 认词那一步要好几分钟 | 回落到了 faster-whisper（A 卡纯 CPU 硬算）；装第 2 节 audiocpp_cli + Qwen，或配 whisper.cpp Vulkan |
| 歌库是 0 首 | 数据目录找不到；看 `DSH_SING_HOME` 和 `~/.dsh/dsh-xiaoman-cover/songs` |

## 9. 训练自己的音色（换声那一步的模型）

引擎和桥都要有一个音色模型：`DSVC_CKPT` 指向哪，引擎就载哪个。没有就自己训一个——用**官方 DDSP-SVC 6.3**（就是第 3 节一键准备装进来的那套源码），训出来的模型天然和引擎匹配。

### 9.0 先说清楚有两条路

| | 路线一：SVCFusion（我们本机就是这套，训出过能用的模型） | 路线二：官方 DDSP-SVC 6.3（一键准备自动装，轻量） |
| --- | --- | --- |
| 前置 | 先装 SVCFusion 整合包：官网 <https://www.svcfusion.com> 拿夸克网盘链接，约 1–2GB，带启动器 GUI | 一键准备已经装好：`<数据目录>/svc`，约 770MB |
| 底模 | 启动器「小工具 → DLC 安装」下 `ddsp6.3_6x512_6x1024.sf_dlc`（219.7MB）——[SVCFusion/DDSP6.3-Pretrain](https://huggingface.co/SVCFusion/DDSP6.3-Pretrain) 里有 7 档，6x512_6x1024 是我们用的 | 官方 contentvec / rmvpe / nsf_hifigan，一键准备已装 |
| 声码器 | 同启动器下 `pc_nsf_hifigan_44.1k_hop512_128bin_2025.02.sf_dlc`（84.9MB）——[SVCFusion/DLC-Vocoders](https://huggingface.co/SVCFusion/DLC-Vocoders) | 同上（官方 nsf_hifigan model） |
| 训练 | 启动器界面点点就行，数据集放 `dataset_raw` | `preprocess.py` + `train_reflow.py`（下面 9.1–9.4） |
| 产物 | `project/exp/xxx/model_xxxx.pt` | `exp/myvoice/model_xxxx.pt` |
| 接到引擎 | 把 `bridge/ddsp_server.py` 放进 SVCFusion 的 `project/`，桥的 `DSVC_HOME`/`DSVC_PY` 指向它 | 一键准备好的 `svc` 目录直接用 |

注意：SVCFusion 那套是 `.sf_dlc` 格式，**只有它的启动器能装**，不是解压就能用的裸权重；HF 上那两页是给启动器的 DLC 源，不是直接下载手放。
两种模型**互不兼容**（官方是 `source_conv`，SVCFusion 魔改版是 `m_source`/`noise_convs`），训了哪种就接哪种引擎，别混。

下面 9.1–9.6 写的是**路线二（官方 6.3）**的完整步骤；走路线一的，训练在启动器里点，9.5 的接法把路径换成 SVCFusion 的 `project` 即可。

> 不要用 SVC Fusion 之类的整合包训：它们改过 generator 结构，模型放进官方 6.3 会报 `Missing key(s): "source_conv.weight"`。反过来也一样。

### 9.0.1 插件里直接训（推荐，最省事）

学歌页往下拉，有张「训练音色模型」卡片：填干声 wav 的目录（至少 3 个，放一层子目录也行），点「开始训练」。插件自己会把整条链路做完：

- 按 90%/10% 切到 `<数据目录>/svc/data/train|val`（硬链接，不复制、不占空间）
- 照 `configs/reflow.yaml` 写一份 `exp/<名字>/config.yaml`（`interval_val` 调成 5，短训练也能留下模型）
- 跑预处理 → 训练 → 取最新 `model_*.pt`；卡片上实时显示「预处理中 / 训练第几步 / 练好了 xxx.pt」
- 练完**自动把「她的声音」指到新模型**，不用手动填路径

> 预处理在 Windows 上不能直接用官方 `preprocess.py`（它的多进程在 spawn 时会把配置对象序列化坏，报 `TypeError: 'NoneType' object is not callable`），插件用 `preprocess_one.py` 单进程跑同一套特征，速度够用。

显卡：N 卡直接能跑；**A 卡要 ROCm 版 torch**（见 9.2 的注意）；没独显只能 CPU，很慢。

下面是**手动路线**（知道自己在干什么、或不走插件时用）；插件按钮走的也是同一套流程。

### 9.1 准备语料

- 15–30 分钟**干净人声**：不要音乐、不要混响、不要别人插话
- 44.1kHz / 单声道 / 16bit WAV，尽量切成 2–10 秒的短句（训练时按 2 秒随机截）
- 放 `<引擎目录>/data/train/audio/`，另留 10% 放 `<引擎目录>/data/val/audio/`（没有 val 也能训，验证集空着）
- 参考量级：929 条短句（约 18 分钟）够训出一个能用的音色

### 9.2 复制一份配置

在 `<数据目录>/svc/` 里：

```bash
cp configs/reflow.yaml configs/reflow_myvoice.yaml
```

要改的只有三处，其余保持默认（44.1k、block 512、RectifiedFlow、rmvpe 提 f0、contentvec768l12、batch 48、lr 5e-4）：

| 字段 | 改成 |
| --- | --- |
| `data.train_path` | 你的 `data/train` |
| `data.valid_path` | 你的 `data/val` |
| `env.expdir` | `exp/myvoice`（产物目录） |

`device: cuda` 保持；只有 CPU 就改 `cpu`（会很慢）。

> **显卡注意**：`device: cuda` 是给 N 卡的——一键准备装进学歌环境的那套 torch 是 cu126 版，N 卡直接能跑。**AMD 卡**（比如 7900 XTX）那个环境里是 CPU 版 torch（`torch.cuda.is_available()` 返回 False），两个选择：把 `device` 改 `cpu`（很慢，几十条语料预处理就要十几分钟，1000 步训练几小时起步），或者给这个 venv 换装 ROCm 版 torch（`pip install torch --index-url https://download.pytorch.org/whl/rocm6.2`，装完再 `import torch` 确认）。另外官方 `preprocess.py` 里 `torch.load('pretrain/rmvpe/model.pt')` 没带 `map_location`，在 CPU 版 torch 下会报 `Attempting to deserialize object on a CUDA device`——换成 ROCm torch 或 CPU 版带 map_location 的补丁都能绕。

### 9.3 预处理

```bash
python preprocess.py -c configs/reflow_myvoice.yaml
```

会在 `train_path` / `valid_path` 下生成 `units/`、`f0/`、`volume/`、`mel/`、`aug_mel/`、`aug_vol/`、`pitch_aug_dict.npy`。

三个前置权重第 3 节已经装好：`pretrain/contentvec/pytorch_model.bin`（378MB）、`pretrain/rmvpe/model.pt`（337MB）、`pretrain/nsf_hifigan/model`（53MB）。

### 9.4 训练

```bash
python train_reflow.py -c configs/reflow_myvoice.yaml
```

- 每 `train.interval_val` 步存一个 `exp/myvoice/model_xxxx.pt`（插件里默认 5；手动配置默认 500，**轮数少于它就不会留下模型**）
- 作者 5090 上大约 3–4 batch/s，10000 步 1 小时上下；4090 两三个小时；CPU 基本别提
- 听到 4000–6000 步觉得像了就可以停，不必等满
- 产物约 200MB

### 9.5 接到引擎

引擎自动部署后默认读 `exp/default/model_0.pt`。换自己的：

- **在插件里换（推荐）**：侧栏「学歌设置 → 高级设置 → 路径 → 换声模型」填 `exp/myvoice/model_xxxx.pt` 的完整路径，点「换上」。桥会在后台重启引擎载它（第一次约半分钟）；之后每次学歌前插件会自动检查，引擎里不是这个模型就再送一次
- **命令行**：起引擎前 `set DSVC_CKPT=D:/.../exp/myvoice/model_10000.pt`（`bridge/README.md` 有完整环境变量）

`DSVC_PITCH` 默认 `fcpe`，想换 rmvpe 就设 `DSVC_PITCH=rmvpe`。

### 9.6 在插件里用上这个声音

1. 侧栏「小满的歌 → 学歌设置 → 高级设置 → 路径 → 换声模型」，填 `exp/myvoice/model_xxxx.pt`，点「换上」——**真正加载音色的是引擎，不是插件**
2. 「学歌设置 → 声音」那一栏可以把同一个 `.pt` 拖进去，只是给插件记个名字和试听；换声生不生效只看「换声模型」那一项
3. 桥/引擎重启后不用手动管：下次学歌前插件会发现引擎里不是这个模型，自动再送一次

> 模型只该用在你自己或已获授权的声音上。拿真人声音训完公开分发，就是声音克隆。

---

有改动就提 PR。这份链路是我们自己一台台机器调出来的，欢迎把你的机器型号和踩到的坑写进 issue。
