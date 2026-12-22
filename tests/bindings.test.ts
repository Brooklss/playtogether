import { describe, expect, it } from 'vitest';
import { ACTIONS, bind, boundTo, canBind, codeName, hintFor, unbind, type Binds } from '../src/platform/input/bindings';

describe('custom controls', () => {
  it('uses the defaults, with no key doing two things', () => {
    for (const d of ['keys', 'pads'] as const) {
      const all = ACTIONS.flatMap((a) => boundTo({}, d, a.id));
      expect(new Set(all).size).toBe(all.length);
      expect(all.every(canBind)).toBe(true);
    }
  });
  it('changes a key', () => {
    const b: Binds = {};
    expect(bind(b, 'keys', 'repair', 'KeyT', 'KeyG')).toBe(null);
    expect(boundTo(b, 'keys', 'repair')).toEqual(['KeyG']);
    expect(hintFor(b, 'keys', 'repair')).toBe('G');
  });
  it('swaps with the action that had the key', () => {
    const b: Binds = {};
    expect(bind(b, 'keys', 'repair', 'KeyT', 'KeyE')).toBe('secondary');
    expect(boundTo(b, 'keys', 'repair')).toEqual(['KeyE']);
    expect(boundTo(b, 'keys', 'secondary')[0]).toBe('KeyT');
  });
  it('adds, takes away and removes keys', () => {
    const b: Binds = {};
    expect(bind(b, 'pads', 'primary', null, 10)).toBe('repair');
    expect(boundTo(b, 'pads', 'primary')).toEqual([0, 5, 10]);
    expect(boundTo(b, 'pads', 'repair')).toEqual([]);
    expect(hintFor(b, 'pads', 'repair')).toBe('');
    unbind(b, 'pads', 'primary', 0);
    expect(boundTo(b, 'pads', 'primary')).toEqual([5, 10]);
  });
  it('refuses reserved keys and survives broken saved data', () => {
    const b: Binds = {};
    bind(b, 'keys', 'repair', 'KeyT', 'Escape');
    expect(boundTo(b, 'keys', 'repair')).toEqual(['KeyT']);
    expect(boundTo({ keys: { repair: [3, null, 'KeyP'] as never } }, 'keys', 'repair')).toEqual(['KeyP']);
    expect(boundTo({ keys: { repair: 'x' as never } }, 'keys', 'repair')).toEqual(['KeyT']);
    expect([codeName('ShiftLeft'), codeName('Digit1'), codeName('Slash'), codeName(0)]).toEqual(['Left Shift', '1', '/', 'A']);
  });
});
