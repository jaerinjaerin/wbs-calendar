import { describe, it, expect } from 'vitest';
import { tokenOk } from '../exportAuth';

describe('tokenOk', () => {
  it('accepts the exact bearer token', () => {
    expect(tokenOk('Bearer s3cret', 's3cret')).toBe(true);
  });
  it('rejects wrong, missing, or non-bearer headers', () => {
    expect(tokenOk('Bearer nope', 's3cret')).toBe(false);
    expect(tokenOk('Bearer s3cret!', 's3cret')).toBe(false);
    expect(tokenOk(null, 's3cret')).toBe(false);
    expect(tokenOk('s3cret', 's3cret')).toBe(false);
  });
  it('fails closed when no token is configured', () => {
    expect(tokenOk('Bearer ', '')).toBe(false);
    expect(tokenOk('Bearer x', undefined)).toBe(false);
  });
});
