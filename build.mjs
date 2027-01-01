// 宿主端 → lib/index.js（Node ESM）；网页端 → lib/client.js（DSH 的动态 client 模块，React 由网页外壳提供）
import { build } from 'esbuild';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const pkg = JSON.parse(await readFile(new URL('./package.json', import.meta.url), 'utf8'));

// 2026-12-18 审计 P3-9：构建前先确认 app/web/src/ui2 与 plugin/src/ui2 两份副本完全一致
// 2026-12-20：桌面源码正本在 F:/Xiaoman/xiaoman-sing（插件迁移后旧的 plugin/../../tools 是指向旧布局的旧脚本，会误报三份 ui2 不同）；用真正的同步检查脚本
// 2026-12-27：检查脚本已入库（两仓库 scripts/check-ui2-sync.mjs 同内容）；真源 = xiaoman-sing-app/web/src/ui2
const syncCheck = fileURLToPath(new URL('./scripts/check-ui2-sync.mjs', import.meta.url));
const checked = spawnSync(process.execPath, [syncCheck], { stdio: 'inherit' });
if (checked.status !== 0) process.exit(checked.status ?? 1);

await rm('lib', { recursive: true, force: true });
// 插件本体和 AI 工具两个入口，共用的模块（runtime.ts）拆进 lib/chunks/，两边拿到的是同一份
await build({
  entryPoints: { index: 'src/index.ts', agent: 'src/agent.ts' },
  outdir: 'lib',
  chunkNames: 'chunks/[name]-[hash]',
  splitting: true,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  // 宿主提供，不进 bundle
  sourcemap: true,
});
await build({
  entryPoints: ['src/client.tsx'],
  outfile: 'lib/client.js',
  bundle: true,
  platform: 'browser',
  format: 'cjs',
  target: 'es2022',
  // 2027-01-01 UX 首批：示例试听 mp3 内嵌进 client bundle（DSH 页面下没有独立静态路由）
  loader: { '.mp3': 'dataurl' },
  jsx: 'automatic',
  external: ['react', 'react/jsx-runtime'],
  minify: true,
  banner: { js: 'window.__ModuleLoader__.load({id:"dsh-xiaoman-cover",factory:(require)=>{var module={exports:{}};var exports=module.exports;' },
  footer: { js: 'return module.exports;}});' },
  define: { 'process.env.NODE_ENV': '"production"', __SING_VERSION__: JSON.stringify(pkg.version) },
});
// 2026-12-23：Rust 的更新检查从 <runtime>/plugin/package.json 读本地版本；插件包 runtime/ 只有 plugin/assets，这里补一份当前版本的 package.json
// 2026-12-25：DSH 插件模式（headless）一键准备会从 <runtime>/plugin/{assets,engine,bridge} 取资源；runtime/ 不入库，必须构建时生成完整三件套
const runtimePlugin = (p) => fileURLToPath(new URL(`./runtime/plugin/${p}`, import.meta.url));
const srcDir = (p) => fileURLToPath(new URL(`./${p}`, import.meta.url));
const skipPy = (s) => !s.replaceAll(String.fromCharCode(92), '/').includes('__pycache__');
const skipBridge = (s) => { const n = s.replaceAll(String.fromCharCode(92), '/'); return !n.includes('__pycache__') && !n.includes('/work') && !n.endsWith('server.mjs') && !n.endsWith('.log') && !n.endsWith('/token'); };
await mkdir(new URL('./runtime/plugin/', import.meta.url), { recursive: true });
await rm(runtimePlugin('assets'), { recursive: true, force: true });
await cp(srcDir('assets'), runtimePlugin('assets'), { recursive: true, filter: skipPy });
await rm(runtimePlugin('engine'), { recursive: true, force: true });
await cp(srcDir('engine'), runtimePlugin('engine'), { recursive: true, filter: skipPy });
await rm(runtimePlugin('bridge'), { recursive: true, force: true });
await cp(srcDir('bridge'), runtimePlugin('bridge'), { recursive: true, filter: skipBridge });
await writeFile(new URL('./runtime/plugin/package.json', import.meta.url), JSON.stringify({ name: pkg.name, version: pkg.version }, null, 2) + '\n', 'utf8');
console.log('built lib/index.js and lib/client.js');
