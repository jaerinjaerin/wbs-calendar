import { describe, it, expect } from 'vitest';
import { tokenOk } from '../exportAuth';

const TOKEN = 'a'.repeat(32);

describe('tokenOk', () => {
  it('accepts the exact bearer token', () => {
    expect(tokenOk(`Bearer ${TOKEN}`, TOKEN)).toBe(true);
  });
  it('rejects wrong, missing, or non-bearer headers', () => {
    expect(tokenOk('Bearer nope', TOKEN)).toBe(false);
    expect(tokenOk(`Bearer ${TOKEN}!`, TOKEN)).toBe(false);
    expect(tokenOk(null, TOKEN)).toBe(false);
    expect(tokenOk(TOKEN, TOKEN)).toBe(false);
  });
  it('rejects a configured token that is too short to resist guessing', () => {
    expect(tokenOk('Bearer short', 'short')).toBe(false);
  });
  it('fails closed when no token is configured', () => {
    expect(tokenOk('Bearer ', '')).toBe(false);
    expect(tokenOk('Bearer x', undefined)).toBe(false);
  });
});
