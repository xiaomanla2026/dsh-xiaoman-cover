/** Semver-ish version comparison that understands prerelease tags such as 0.4.4-dev.2. */
export function cmpVer(a: string, b: string): number {
  const parse = (v: string) => {
    const clean = String(v || '').trim().replace(/^v/i, '').split('+')[0];
    const [core, pre = ''] = clean.split('-');
    const nums = core.split('.').filter((x) => x !== '').map((x) => {
      const n = Number.parseInt(x, 10);
      return Number.isFinite(n) ? n : 0;
    });
    const preIds = pre ? pre.split('.') : [];
    return { nums, preIds };
  };
  const A = parse(a), B = parse(b);
  const n = Math.max(A.nums.length, B.nums.length, 3);
  for (let i = 0; i < n; i++) {
    const d = (A.nums[i] || 0) - (B.nums[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  // Same core version: a release is newer than a prerelease.
  if (!A.preIds.length && !B.preIds.length) return 0;
  if (!A.preIds.length) return 1;
  if (!B.preIds.length) return -1;
  const m = Math.max(A.preIds.length, B.preIds.length);
  for (let i = 0; i < m; i++) {
    if (i >= A.preIds.length) return -1;
    if (i >= B.preIds.length) return 1;
    const x = A.preIds[i], y = B.preIds[i];
    const xn = /^\d+$/.test(x), yn = /^\d+$/.test(y);
    if (xn && yn) {
      const d = Number(x) - Number(y);
      if (d) return d > 0 ? 1 : -1;
    } else if (xn !== yn) {
      return xn ? -1 : 1;
    } else if (x !== y) {
      return x > y ? 1 : -1;
    }
  }
  return 0;
}
