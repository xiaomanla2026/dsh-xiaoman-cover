import { describe, expect, it } from 'vitest';
import { hostDenied, type HostConnection } from '../src/index';

const req = new Request('http://127.0.0.1:6756/api/dsh-xiaoman-cover/library');

describe('hostDenied 宿主准入', () => {
  it('拿不到 connection 就拒绝', () => {
    expect(hostDenied(undefined, req)).toBe(403);
  });

  it('宿主没有准入接口就拒绝，不退回只看 Host / Origin / 回环', () => {
    expect(hostDenied({} as HostConnection, req)).toBe(403);
  });

  it('requestRejection 放行（undefined）时通过', () => {
    expect(hostDenied({ requestRejection: () => undefined } as unknown as HostConnection, req)).toBeUndefined();
  });

  it('requestRejection 拒绝时带出状态码', () => {
    expect(hostDenied({ requestRejection: () => 401 } as unknown as HostConnection, req)).toBe(401);
  });

  it('0.2.3 的 admit 拒绝时带出状态码', () => {
    expect(hostDenied({ admit: () => ({ rejection: 403 }) } as unknown as HostConnection, req)).toBe(403);
  });

  it('0.2.3 的 admit 放行（带 peer）时通过', () => {
    expect(hostDenied({ admit: () => ({ peer: 'operator' }) } as unknown as HostConnection, req)).toBeUndefined();
  });

  it('admit 返回 undefined 视为没通过', () => {
    expect(hostDenied({ admit: () => undefined } as unknown as HostConnection, req)).toBe(403);
  });

  it('准入接口抛错一律拒绝', () => {
    const c = { requestRejection: () => { throw new Error('boom'); } } as unknown as HostConnection;
    expect(hostDenied(c, req)).toBe(403);
  });
});
