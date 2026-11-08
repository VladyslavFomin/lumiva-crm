import { normAgentEngine } from './ai-office.service';

const K = '33333333-3333-4333-8333-333333333333';

describe('AI department agent engine', () => {
  it('defaults to inherit', () => {
    expect(normAgentEngine(undefined)).toEqual({ mode: 'inherit', connectionId: null, model: null });
    expect(normAgentEngine({ mode: 'byok' })).toEqual({ mode: 'inherit', connectionId: null, model: null });
  });
  it('keeps own key and a sane model', () => {
    expect(normAgentEngine({ mode: 'byok', connectionId: K, model: ' claude-opus-5-5 ' })).toEqual({ mode: 'byok', connectionId: K, model: 'claude-opus-5-5' });
    expect(normAgentEngine({ mode: 'byok', connectionId: K, model: 'bad model; drop' }).model).toBeNull();
  });
  it('platform drops key and model', () => {
    expect(normAgentEngine({ mode: 'platform', connectionId: K, model: 'gpt-4.1' })).toEqual({ mode: 'platform', connectionId: null, model: null });
  });
});
