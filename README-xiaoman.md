# dsh-xiaoman-cover（我们自己的唱歌插件）—— 内部改动记录

这是 [luckui/dsh-singinglab](https://github.com/luckui/dsh-singinglab)（MIT）的 fork，独立成 **dsh-xiaoman-cover** 包，和原版可以并存（路由前缀、module id、cordis id 全不同，只有数据目录共用）。

## 装法

在 DSH 的 profile 目录 `F:/Users/Administrator/.dsh/profiles/desktop`：

```jsonc
// package.json
"dependencies": { "dsh-xiaoman-cover": "link:F:/Xiaoman/tools/dsh-sing-xiaoman" },
"dsh": { "profile": { "bundles": [ /* … */ "dsh-xiaoman-cover" ] } }
```

`node_modules/dsh-xiaoman-cover` 是 junction → 本目录（`F:/Xiaoman/tools/dsh-sing-xiaoman`）。

- 原版整包备份：`node_modules/dsh-singinglab.bak-20261129`
- 旧 junction 备份：`node_modules/dsh-singinglab.bak-junction-20261129`
- **别在 profile 目录里跑 pnpm/npm install**：会把 npm 上的 `dsh-singinglab@0.0.1` 装回来覆盖 junction

## 构建

```bash
cd F:/Xiaoman/tools/dsh-sing-xiaoman
node build.mjs        # 产出 lib/index.js、lib/agent.js、lib/client.js
npx tsc -p tsconfig.json --noEmit   # 类型检查
```

⚠️ `@deepseek-ai/dsh-tools` **不能** external：`src/agent.ts` 从它 import `defineTool`，而 profile 的 node_modules 里没有这个包。build.mjs 会把它 inline 进 `lib/agent.js`（约 328KB）。2026-11-29 就因为这条整个插件加载失败过。

## 相对原版改了什么

**python 资产**（`assets/sing/`）：`edit_worker.py`、`lyrics.py`、`pitch_fix.py`、`prepare.py`、`quality.py`、`relyric.py`、`svc_convert.py` 全部换成我们那份；新增 `run_msst.py`（MSST 启动脚本，自带，不用放临时目录）。

- 换声：`svc_convert.py` 不再跑 RVC，POST 给换声桥（默认 `http://127.0.0.1:9881`，可用 `DSH_SING_SVC` 覆盖）
- 修音页：`edit_worker.py` 同样走桥，逐音音高（f0）透传，不再需要 RVC 权重
- 歌词：whisper-large-v3 听词 → 网易云认歌取官方 LRC → 逐行对齐（`prepare.py` 264-281）

**src**

- `index.ts`：新增 `ToolPaths`（10 项路径）与 `Settings.paths`；`normalize()` 补默认；`msstEntry` 空则用包内 `assets/sing/run_msst.py`
- `studio.ts`：`env()` 注入 `DSH_SING_SVC`；`plan()` 把 paths 传给 recipe
- `recipe.ts`：`buildConfig(..., paths)`，MSST 十项用 `pick(paths.x, 默认)`；缺 `msstPython`/`msstHome` 时抛人话
- `learner.ts`：支持本地文件学歌（`req.file`），id 用 `local-<文件名>`
- `library.ts`：歌库 id 正则允许中文（`/^[\w\u4e00-\u9fa5-][\w.\u4e00-\u9fa5-]{0,79}$/`）
- `agent.ts`：新增 `music_control`；`music_learn` 加 `file`
- `client.tsx`：侧栏 label 改成「小满的歌」
- `runtime.ts` + `ui/api.ts` + `ui/engine.ts` + `index.ts`：新增 `POST /api/dsh-xiaoman-cover/player`，支持 pause/resume/stop/next/prev/seek/volume

**工具名**：`singinglab_*` → `music_*`（10 个）。

**路由前缀**：`/api/dsh-singinglab/*` → `/api/dsh-xiaoman-cover/*`（12 处）。

## 数据目录

已迁到 `~/.dsh/dsh-xiaoman-cover/`（首次启动自动把旧目录改名，歌不丢）。`DSH_SING_HOME` 可覆盖。

## 还没做的

- 浮动播放条点 × 后被 `pushCommand({type:'edited'})` 弹回来
- 桌宠右键接播放/暂停/下一首
- 歌库补全（`F:/Xiaoman/songs_final/` 里还有会唱的没进库）

## 改名 dsh-sing → dsh-xiaoman-cover（2026-11-29 21:30）

原因：插件市场里已有别人的 dsh-sing（leicanxi/dsh-sing，QQ 点歌 + Replicate 云端 RVC），两个包同名会撞 node_modules 目录名和 cordis id。

改了这些：package.json / package-lock.json 的 name、cordis.patch.yml 两条 id+name、build.mjs 的 banner module id、src 全部 12 处路由前缀 /api/dsh-sing/* → /api/dsh-xiaoman-cover/*、client.tsx 的 PANEL_ID、agent name、profile package.json 的 dependencies 键与 bundles 项、node_modules 里的 junction 目录名（旧的重命名成 dsh-sing.bak-junction-20261129）、README/INSTALL 文档。

已改：数据目录 ~/.dsh/dsh-xiaoman-cover（旧目录自动改名过来）、GitHub 仓库名（还是 dsh-sing）、目录 F:/Xiaoman/tools/dsh-sing-xiaoman。

验证：node build.mjs 通过、npx tsc --noEmit 通过；重启 DSH 后看侧栏「小满的歌」能否打开、music_status 是否 10 首。
