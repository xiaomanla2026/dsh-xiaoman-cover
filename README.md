<div align="center">

<img src="./docs/hero.jpg" alt="小满的歌" width="100%">

# 🐟 小满的歌 · dsh-xiaoman-sing

**DeepSeek Harness 的唱歌插件：跟她说想听什么，她去学，在你自己的显卡上唱给你听。**

[![license](https://img.shields.io/badge/license-MIT-ff8fb6)](LICENSE)
[![DSH plugin](https://img.shields.io/badge/DeepSeek%20Harness-plugin-262b45)](https://github.com/deepseek-ai)

</div>

---

## 30 秒看懂

- **一句话**：在 DSH 里说「唱一首 XX」，她去学，学完用你的声音唱给你听——分离、换声、混音全在你自己的显卡上，音频不上传。
- **装完就能用**：点一次「一键准备」，自动装好 Python/PyTorch、分离模型（约 3.3GB）、听词组件、换声桥、换声引擎；NVIDIA 走 CUDA、AMD 走官方 ROCm、没独显会提示不推荐。
- **链路随便改**：取音频 → 分离 → 拆主唱 → 去混响 → 定调 → 换声 → 混音 → 对词，每一步都能换做法、能加能减，存成自己的链路。
- **能训自己的音色**：插件里直接训 DDSP-SVC 6.3，练完自动接上换声。
- **断网也能学**：本地浏览面板挑一首就能学，不联网也出歌。
- **QQ 点歌**：配套 [dsh-xiaoman-sing-qq](https://github.com/xiaomanla2026/dsh-xiaoman-sing-qq)，群里「@她 唱一首 XX」，学完直接发语音条。

| 硬件 | 一首歌大概多久 |
| --- | --- |
| NVIDIA 6GB+ 显存，或 AMD RX 6000/7000（ROCm） | 3–9 分钟 |
| 只有核显 / 纯 CPU | 不推荐：分离这一首就要几个小时，插件会提示 |

---

这是 [luckui/dsh-singinglab](https://github.com/luckui/dsh-singinglab)（大肥鱼唱歌实验室，MIT）的 fork。

播放器、修音页、歌库、自动定调、自动修音高这些原来的东西都保留；**换掉的是学歌和换声这条链路**——从「插件自带 RVC 环境 + 货架模型」改成「本机 MSST 分离 + becruily 拆主唱 + anvuew 去混响 + Qwen3-ASR 听词取官方词 + DDSP-SVC 6.3 换声」。装完插件点一次「一键准备」，分离模型、听词组件、换声桥、换声引擎都会自动装好；想训自己的音色，插件里有训练页。

改的动机很实际：原版把模型路径写死在作者机器上，换一台机器就跑不动；而本机已经有一整套更快、更干净的分离与换声模型。

## 🎤 能干什么

- **一句话点歌**：「我想听晴天」。她去 B 站找（或直接用你给的无损文件），学会就放。
- **学歌全在本地**：分离、拆主唱、去混响、认歌取词、换声、定调，都在你自己的显卡上跑，不上传音频。
- **断网也能学**：歌库页点「本地浏览」，挑一个音频文件（wav/mp3/flac/m4a）就能学，分离、换声、听词全在本机跑，不联网也能出歌。
- **本地浏览只读文件名**：面板只列你点开那个目录里的文件名和大小，不读音频内容、不上传、也不自己乱扫盘；只有你点「本地浏览」时才打开。
- **歌词准**：先用 Qwen3-ASR（没装就自动回落 whisper）听出这首歌在唱什么，认出来之后取**官方歌词**，再把每一行对齐到时间轴上。
- **自动定调**：按这首歌的最低音和最高音，算出她唱得了的调。
- **自动修音高**：查出被和声拽低一个八度的地方，自动修好。
- **装完就能用**：一键准备自动装听词组件（Qwen3-ASR + 对时间模型）、换声桥、换声引擎，不用自己找模型、填路径。
- **设置页很安静**：一切就绪后只留「她的声音」；训练音色、重新检查这些收在训练卡和「高级设置」里，要用才展开。
- **链路随便改**：步骤库 10 步，可以加步、减步、换做法，满意的链路能存下来复用（设置里或学歌页都能改）。
- **QQ 点歌**：配 [dsh-xiaoman-sing-qq](https://github.com/xiaomanla2026/dsh-xiaoman-sing-qq)，群里发「唱 晴天」她自己学会、唱完发回来。
- **训练自己的音色**：给一段干声，插件里直接训（N 卡/A 卡都能跑，A 卡要 ROCm 版 torch），训完自动成为「她的声音」。
- **修音页**：频谱上拖音符改音高，逐音生效；也可以直接跟她说「第二段副歌不对」。
- **会动的播放器**：歌词映在窗玻璃上，海面跟着音乐闪光，夜里会下雨。

## 📷 截图

![歌库主页](https://cdn.jsdelivr.net/gh/xiaomanla2026/dsh-xiaoman-sing@main/docs/screenshots/library.jpg)

**歌库**：学会的歌和存进来的原曲都在这里；封面按歌名+歌手自动去找，对不上就不硬配。

![播放页](https://cdn.jsdelivr.net/gh/xiaomanla2026/dsh-xiaoman-sing@main/docs/screenshots/player.jpg)

**播放**：歌词映在窗玻璃上，跟着唱；夜里会下雨。

![本地文件](https://cdn.jsdelivr.net/gh/xiaomanla2026/dsh-xiaoman-sing@main/docs/screenshots/local-file.jpg)

**本地文件**：整个磁盘点着挑，断网也能学。

![学歌设置](https://cdn.jsdelivr.net/gh/xiaomanla2026/dsh-xiaoman-sing@main/docs/screenshots/studio.jpg)

**学歌设置**：就绪后只留「她的声音」，别的都收起来。

![链路自定义](https://cdn.jsdelivr.net/gh/xiaomanla2026/dsh-xiaoman-sing@main/docs/screenshots/chain.jpg)

**链路自定义**：推荐 / 快速 / 轻量 / 自定义四档，10 步可加可减可存。

![模型货架](https://cdn.jsdelivr.net/gh/xiaomanla2026/dsh-xiaoman-sing@main/docs/screenshots/shelf.jpg)

**模型货架**：41 个模型，点一下下载，也能把你电脑里已有的导进来。

![QQ 群点歌](https://cdn.jsdelivr.net/gh/xiaomanla2026/dsh-xiaoman-sing@main/docs/screenshots/qq.png)

**QQ 群点歌**（配套插件）：群里说「唱一首」，学完直接发语音。

## 🔀 为什么换掉原版 dsh-singinglab

原版能跑，但它是「作者自己机器上能用」的状态。我们照着自己机器重做了一遍——重点不是功能多，是**装完就能用、哪儿不合适能自己改**。

| 原版 | 我们 | 好处 |
| --- | --- | --- |
| 换声靠 RVC 权重（.pth + .index） | 换声走 HTTP 桥 + DDSP-SVC 6.3（约 770MB，一键准备自动装） | 不用 RVC 权重，还能训自己的音色 |
| 显卡只提 NVIDIA（8GB 以上） | N 卡 CUDA、A 卡 ROCm 自动选，没独显直接劝别装 | A 卡也能跑 GPU |
| 听词用 whisper | Qwen3-ASR + ForcedAligner，按静音分段对齐 | 4 分钟整首也能逐行对时间 |
| 货架 4 个模型（PolarFormer / becruily / anvuew / whisper） | 全架构 MSST + 41 个模型货架 | 想换模型（换架构也行）直接下 |
| 配方三档，步骤固定 | 步骤库 10 步，可加可减可存 | 想快用快速配方（约 400MB），想好走推荐 |
| 只能 B 站学 | 本地文件 + 本地目录浏览，断网也能学 | 手里有无损就用无损 |
| 没有训练 | 插件里直接训 DDSP-SVC 音色 | 自己的声音自己训 |
| 没有原曲 / 两轨换声 / 删歌 / QQ 点歌 | 都有 | 轻量用法 + 群里点歌 |
| 依赖里带 Applio（RVC 推理） | 已删，只留 MSST 推理 + 换声桥 | 包更小，少一个 RVC 依赖 |

## 🚀 安装

请先读 **[INSTALL.md](./INSTALL.md)**：插件包本身只有代码（2.7MB）；分离模型（约 3.3GB）、听词组件（约 3.6GB）、换声引擎（约 770MB）由「一键准备」自动下，只有音色模型要你自己准备（可以用训练页训）。

```bash
git clone https://github.com/xiaomanla2026/dsh-xiaoman-sing.git dsh-xiaoman-sing
cd dsh-xiaoman-sing
npm install
npm run build        # 产出 lib/index.js、lib/agent.js、lib/client.js
```

然后在 DSH 的 profile（`~/.dsh/profiles/desktop`）里登记：

```jsonc
// package.json
"dependencies": { "dsh-xiaoman-sing": "link:F:/path/to/dsh-sing-xiaoman" },
"dsh": { "profile": { "bundles": [ "…", "dsh-xiaoman-sing" ] } }
```

重启 DSH，侧栏出现「小满的歌」。

## ⚙️ 配置

学歌要用的每一项路径都能在「学歌设置 → 高级设置 → 路径」里填（也可以手改设置文件），不用动代码：

**留空的项 = 用默认**（「一键准备」已经装好的那些在数据目录里，不用填）。只有想换成自己那份时才填：

```json
{
  "paths": {
    "msstPython": "",
    "msstHome": "",
    "msstEntry": "",
    "whisperCli": "…/whisper-cli.exe",
    "whisperGgml": "…/ggml-large-v3.bin",
    "asrCli": "…/audiocpp_cli.exe",
    "asrModel": "…/qwen3-asr-1.7b-q8_0.gguf",
    "asrAligner": "…/qwen3-forced-aligner-0.6b-q8_0.gguf",
    "logicCfg": "…/configs/logic_pro_config_v1.yaml",
    "logicCkpt": "…/pretrain/logic_roformer.pt",
    "karaCfg": "…/configs/config_karaoke_becruily.yaml",
    "karaCkpt": "…/pretrain/mel_band_roformer_karaoke_becruily.ckpt",
    "dereverbCfg": "…/configs/dereverb_mel_band_roformer_anvuew.yaml",
    "dereverbCkpt": "…/pretrain/dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt",
    "svcUrl": "http://127.0.0.1:9881"
  }
}
```

- `msstEntry` 留空 = 用包里自带的 `assets/sing/run_msst.py`
- 环境变量优先：`DSH_SING_HOME`（数据目录）、`DSH_SING_SVC`（换声桥地址）

## 📁 数据放哪

默认沿用 `~/.dsh/dsh-singinglab/`（**故意的**：这样从原版升级过来，歌库、声音、设置都不丢）。

```
~/.dsh/dsh-singinglab/
  settings.json     设置（含 paths、配方、用哪个声音）
  songs/            学会的歌，每首一个目录：song.json + mix.mp3 + 分轨
  voices/           导入的音色
  jobs.json         学歌任务队列与进度
```

想放到别的盘，设 `DSH_SING_HOME`。

## 🧰 工具

装好后 DSH 会多出 12 个工具：

| 工具 | 干什么 |
| --- | --- |
| `music_status` | 环境齐不齐、歌库几首、正在学哪首 |
| `music_prepare` | 装学歌环境、下模型（后台） |
| `music_import_voice` | 导入音色 |
| `music_search` | 歌库 + B 站搜歌 |
| `music_learn` | 学一首（BV 号或本地文件） |
| `music_play` | 放一首 |
| `music_control` | 暂停 / 继续 / 停 / 上一首 / 下一首 / 跳秒 / 音量 |
| `music_pitch` | 看某首歌的音高报告 |
| `music_pitch_edit` | 改音高（移调、对准、拉直） |
| `music_pitch_undo` | 撤销修音 |
| `music_train` | 用干声训一个音色模型（后台） |
| `music_train_status` | 看训练进度 |

## ⚠️ 已知限制

- **只在 Windows 上实测过**；Linux 要自己改路径写法。
- **要有独立显卡**（NVIDIA 或 AMD）：分离一首歌 3–9 分钟；没独显会退回 CPU，一首歌要几个小时，插件会直接提示不推荐装。
- **显存**：分离和换声都吃显存，建议 12GB 以上；8GB 能跑，排队久一点。
- **换声模型（.pth）要你自己提供**：插件不附带任何人的声音。分离权重、听词组件、换声引擎由「一键准备」自动下；whisper 只是听词兜底，装好听词组件就不会再去下它。
- **修音页需要换声桥在跑**；不修音、只学歌的话，没桥也能用（自动降级成不换声，出的是原唱）。
- **A 卡**：一键准备会自动装 AMD 官方的 ROCm 版 torch（2.10 + rocm7.13，国内镜像约 14 秒）；2.11+ 的 ROCm 轮子跑 MSST 会炸，别自己升。
- **听词**：默认 Qwen3-ASR（audio.cpp 的 Vulkan 包，N/A/I 卡通吃）；条件不满足才回落到 whisper，而 whisper 底下的 CTranslate2 只认 NVIDIA，AMD / Intel 要按 [INSTALL.md](INSTALL.md) 2.1 换 whisper.cpp 后端。
- **训练音色**：N 卡、A 卡都能训（A 卡用一键准备装好的 ROCm torch）；纯 CPU 不建议。
- **只给伴奏做不了「让她唱」**——那是歌声合成（SVS），另一套工程，没做。

## 🐞 遇到问题

- 装的时候报错、跑不起来、学出来的声音不对，都可以到 [GitHub Issues](https://github.com/xiaomanla2026/dsh-xiaoman-sing/issues) 提，带上报错原文和显卡型号。
- 提之前可以先翻一眼 [INSTALL.md](./INSTALL.md) 的常见问题，大半都在里面。

## 📄 许可

MIT，见 [LICENSE](./LICENSE)。原项目版权归 [luckui](https://github.com/luckui) 所有，本 fork 保留其版权声明。

原版 README 存档在 [README-upstream.md](./README-upstream.md)。我们自己的改动记录在 [README-xiaoman.md](./README-xiaoman.md)。
