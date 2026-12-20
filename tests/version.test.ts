import { describe, expect, it } from 'vitest';
import { cmpVer } from '../src/version';

describe('cmpVer', () => {
  it('compares numeric core versions', () => {
    expect(cmpVer('0.4.2', '0.4.4-dev.2')).toBeLessThan(0);
    expect(cmpVer('0.4.4', '0.4.2')).toBeGreaterThan(0);
    expect(cmpVer('0.4.4', '0.4.4')).toBe(0);
    expect(cmpVer('v0.4.4', '0.4.4')).toBe(0);
  });
  it('handles prerelease versions correctly', () => {
    expect(cmpVer('0.4.4-dev.2', '0.4.2')).toBeGreaterThan(0);
    expect(cmpVer('0.4.2', '0.4.4-dev.2')).toBeLessThan(0);
    expect(cmpVer('0.4.4', '0.4.4-dev.2')).toBeGreaterThan(0);
    expect(cmpVer('0.4.4-dev.2', '0.4.4')).toBeLessThan(0);
    expect(cmpVer('0.4.4-dev.2', '0.4.4-dev.1')).toBeGreaterThan(0);
    expect(cmpVer('0.4.4-dev.10', '0.4.4-dev.2')).toBeGreaterThan(0);
    expect(cmpVer('0.4.4-rc.1', '0.4.4-dev.2')).toBeGreaterThan(0);
  });
});
