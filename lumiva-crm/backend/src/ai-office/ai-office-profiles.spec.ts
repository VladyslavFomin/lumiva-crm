import {
  COMPLAINT_RE,
  OFFICE_RULES,
  OFFICE_TEMPLATES,
  SECRET_RE,
  isQuietHour,
  matrixGrants,
  normalizeMatrix,
  officeProfile,
  profileConnectors,
  profileKpis,
  profileRules,
} from './ai-office-catalog';

describe('AI office department profiles', () => {
  it('content department can never touch leads or client messaging', () => {
    const m = normalizeMatrix({ crm: 'auto', msg: 'auto', finance: 'auto', content: 'auto', tasks: 'auto' }, 'content');
    expect(m.crm).toBe('off');
    expect(m.msg).toBe('off');
    expect(m.finance).toBe('off');
    expect(m.content).toBe('auto');
    const { allowed } = matrixGrants(m);
    expect(allowed.has('update_lead_status')).toBe(false);
    expect(allowed.has('send_email')).toBe(false);
    expect(allowed.has('canva_create_design')).toBe(true);
    expect(allowed.has('create_report')).toBe(true);
  });

  it('caps levels to the profile ceiling (finance reads ads only)', () => {
    expect(normalizeMatrix({ ads: 'auto' }, 'finance').ads).toBe('read');
    expect(normalizeMatrix({ code: 'auto' }, 'support').code).toBe('draft');
  });

  it('custom department keeps everything', () => {
    const m = normalizeMatrix({ crm: 'auto', code: 'auto' }, null);
    expect(m.crm).toBe('auto');
    expect(m.code).toBe('auto');
    expect(profileRules(null, ['approve_sensitive', 'content_follow_brain'])).toEqual(['approve_sensitive']);
  });

  it('rules/kpis/connectors are filtered per department', () => {
    expect(profileRules('content', ['no_client_send_without_approval', 'approve_sensitive', 'write_brain_notes', 'content_follow_brain'])).toEqual([
      'write_brain_notes',
      'content_follow_brain',
    ]);
    expect(profileKpis('content', ['leads_open', 'posts_scheduled_7d', 'tasks_waiting'])).toEqual(['posts_scheduled_7d', 'tasks_waiting']);
    expect(profileConnectors('content', ['crm', 'meta_ads', 'whatsapp', 'canva'])).toEqual(['crm', 'canva']);
    expect(officeProfile('content').clientMessaging).toBe(false);
  });

  it('every profile rule is a known rule and every template fits its profile', () => {
    for (const t of OFFICE_TEMPLATES) {
      const p = officeProfile(t.key);
      p.rules.forEach((r) => expect(OFFICE_RULES).toContain(r));
      expect(profileRules(t.key, t.rules)).toEqual(t.rules);
      expect(profileKpis(t.key, t.kpis)).toEqual(t.kpis);
      expect(profileConnectors(t.key, t.connectors)).toEqual(t.connectors);
      expect(normalizeMatrix(t.permissions, t.key)).toEqual(t.permissions);
    }
  });

  it('helpers', () => {
    expect(isQuietHour('UTC', new Date('2026-11-08T23:30:00Z'))).toBe(true);
    expect(isQuietHour('UTC', new Date('2026-11-08T12:00:00Z'))).toBe(false);
    expect(isQuietHour('Europe/Istanbul', new Date('2026-11-08T19:30:00Z'))).toBe(true); // 22:30 local
    expect(COMPLAINT_RE.test('Хочу вернуть деньги, это обман')).toBe(true);
    expect(COMPLAINT_RE.test('Когда будет доставка?')).toBe(false);
    expect(SECRET_RE.test('token: ghp_abcdefghijklmnopqrstuvwx')).toBe(true);
    expect(SECRET_RE.test('Кнопка не работает на iOS')).toBe(false);
  });
});
