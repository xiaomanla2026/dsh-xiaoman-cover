// 宿主端 → lib/index.js（Node ESM）；网页端 → lib/client.js（DSH 的动态 client 模块，React 由网页外壳提供）
import { build } from 'esbuild';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const pkg = JSON.parse(await readFile(new URL('./package.json', import.meta.url), 'utf8'));

// 2026-12-18 审计 P3-9：构建前先确认 app/web/src/ui2 与 plugin/src/ui2 两份副本完全一致
// 2026-12-20：桌面源码正本在 F:/Xiaoman/xiaoman-sing（插件迁移后旧的 plugin/../../tools 是指向旧布局的旧脚本，会误报三份 ui2 不同）；用真正的同步检查脚本
const syncCheck = fileURLToPath(new URL('../../tools/check-ui2-sync.mjs', import.meta.url));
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
  jsx: 'automatic',
  external: ['react', 'react/jsx-runtime'],
  minify: true,
  banner: { js: 'window.__ModuleLoader__.load({id:"dsh-xiaoman-cover",factory:(require)=>{var module={exports:{}};var exports=module.exports;' },
  footer: { js: 'return module.exports;}});' },
  define: { 'process.env.NODE_ENV': '"production"', __SING_VERSION__: JSON.stringify(pkg.version) },
});
// 2026-12-23：Rust 的更新检查从 <runtime>/plugin/package.json 读本地版本；插件包 runtime/ 只有 plugin/assets，这里补一份当前版本的 package.json
await mkdir(new URL('./runtime/plugin/', import.meta.url), { recursive: true });
await writeFile(new URL('./runtime/plugin/package.json', import.meta.url), JSON.stringify({ name: pkg.name, version: pkg.version }, null, 2) + '\n', 'utf8');
console.log('built lib/index.js and lib/client.js');
