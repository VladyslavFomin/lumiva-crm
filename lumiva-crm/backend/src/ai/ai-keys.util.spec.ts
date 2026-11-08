import { estimateMicros, microsToCents, modelPrice, pickDefaultKey } from './ai-keys.util';

describe('own AI keys', () => {
  it('prices known models, ignores unknown', () => {
    expect(modelPrice('claude-opus-5-5')).toEqual({ inp: 4, out: 20 });
    expect(modelPrice('claude-opus-5')).toEqual({ inp: 5, out: 25 });
    expect(modelPrice('gpt-4.1-mini')).toEqual({ inp: 0.4, out: 1.6 });
    expect(modelPrice('gpt-4.1')).toEqual({ inp: 2, out: 8 });
    expect(modelPrice('my-local-llama')).toBeNull();
  });
  it('estimates in micro-dollars without rounding small calls away', () => {
    // 1000 in + 500 out on Haiku 5.5 = 0.0001 + 0.00025 $ = 350 micros
    expect(estimateMicros('claude-haiku-5-5', 1000, 500)).toBe(350);
    expect(microsToCents(1_000_000)).toBe(100);
    expect(estimateMicros('unknown', 1000, 1000)).toBe(0);
  });
  it('picks the default key, else the first usable', () => {
    const a = { id: 'a', cfg: { apiToken: 'x' } };
    const b = { id: 'b', cfg: { apiToken: 'y', isDefault: true } };
    const c = { id: 'c', cfg: {} };
    expect(pickDefaultKey([a, b])?.id).toBe('b');
    expect(pickDefaultKey([c, a])?.id).toBe('a');
    expect(pickDefaultKey([c])).toBeUndefined();
  });
});
