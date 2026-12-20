import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { judgeInstallerSecurity, normalizeSha256, parseUpdateEntry, sha256File } from '../../../app/xiaoman-sing-app/update-verify.mjs';

const ABC_SHA = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

describe('自动更新元数据与校验（P2-5）', () => {
  it('parseUpdateEntry 兼容旧数组格式与新的 {date, notes, sha256}', () => {
    expect(parseUpdateEntry({ '0.4.2': ['a', 'b'] }, '0.4.2')).toEqual({ notes: ['a', 'b'], sha256: null });
    const e = parseUpdateEntry({ '0.4.3': { date: '2026-12-20', notes: ['c'], sha256: `sha256:${ABC_SHA.toUpperCase()}` } }, '0.4.3');
    expect(e.notes).toEqual(['c']);
    expect(e.sha256).toBe(ABC_SHA);
    expect(parseUpdateEntry({ '0.4.3': { notes: ['c'], sha256: 'not-a-hash' } }, '0.4.3').sha256).toBeNull();
    expect(parseUpdateEntry({}, '0.4.3')).toEqual({ notes: [], sha256: null });
  });

  it('normalizeSha256 只接受 64 位十六进制', () => {
    expect(normalizeSha256(ABC_SHA)).toBe(ABC_SHA);
    expect(normalizeSha256(` sha256:${ABC_SHA} `)).toBe(ABC_SHA);
    expect(normalizeSha256('abc')).toBeNull();
    expect(normalizeSha256(null)).toBeNull();
  });

  it('sha256File 流式计算与已知摘要一致', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'xm-upd-'));
    try {
      const p = join(dir, 'a.bin');
      writeFileSync(p, 'abc');
      expect(await sha256File(p)).toBe(ABC_SHA);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('judgeInstallerSecurity：有 SHA-256 必须匹配；不匹配拒绝', () => {
    expect(judgeInstallerSecurity({ sha256: ABC_SHA, actualSha256: ABC_SHA }).ok).toBe(true);
    expect(judgeInstallerSecurity({ sha256: ABC_SHA, actualSha256: ABC_SHA }).via).toBe('sha256');
    const bad = judgeInstallerSecurity({ sha256: ABC_SHA, actualSha256: '0'.repeat(64), signatureStatus: 'Valid' });
    expect(bad.ok).toBe(false);
    expect(bad.error).toMatch(/SHA-256 校验失败/);
    expect(judgeInstallerSecurity({ sha256: ABC_SHA, actualSha256: null }).ok).toBe(false);
  });

  it('judgeInstallerSecurity：没有 SHA-256 时只在 Authenticode=Valid 才放行', () => {
    expect(judgeInstallerSecurity({ sha256: null, actualSha256: ABC_SHA, signatureStatus: 'Valid' })).toMatchObject({ ok: true, via: 'authenticode' });
    const r = judgeInstallerSecurity({ sha256: null, actualSha256: ABC_SHA, signatureStatus: 'NotSigned' });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/缺少 SHA-256/);
    expect(judgeInstallerSecurity({ signatureStatus: '' }).ok).toBe(false);
  });
});
