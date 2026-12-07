import { timingSafeEqual } from 'node:crypto';

export const MIN_TOKEN_LENGTH = 32;

// Bearer token check for /api/export. Fails closed: a missing or short (guessable) token means nobody gets in.
export function tokenOk(authorization: string | null, expected: string | undefined): boolean {
  if (!expected || expected.length < MIN_TOKEN_LENGTH || !authorization?.startsWith('Bearer ')) return false;
  const given = Buffer.from(authorization.slice(7));
  const want = Buffer.from(expected);
  return given.length === want.length && timingSafeEqual(given, want);
}
