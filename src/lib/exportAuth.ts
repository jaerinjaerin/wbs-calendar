import { timingSafeEqual } from 'node:crypto';

// Bearer token check for /api/export. Fails closed: no configured token means nobody gets in.
export function tokenOk(authorization: string | null, expected: string | undefined): boolean {
  if (!expected || !authorization?.startsWith('Bearer ')) return false;
  const given = Buffer.from(authorization.slice(7));
  const want = Buffer.from(expected);
  return given.length === want.length && timingSafeEqual(given, want);
}
