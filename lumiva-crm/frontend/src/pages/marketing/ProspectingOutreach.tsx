/**
 * Поиск клиентов, этап 3: рассылка предложений по папке (отдел продаж ИИ-офиса) и письма —
 * согласование первых писем сегмента, история отправленных. Движок — prospecting-outreach.service.ts.
 */
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { api } from '../../api/client';
import { useAlertModal } from '../../contexts/AlertModalContext';

type Settings = { enabled: boolean; departmentId: string | null; offer: string; segmentOffer: string; language: string; steps: number[]; approveFirst: number; dailyLimit: number; curatorApproves: boolean };
type Data = {
  settings: Settings; approvedCount: number; lastError: string | null; autoLanguage: string;
  departments: Array<{ id: string; name: string; status: string; templateKey: string | null; curatorId: string | null; curatorName: string | null; curatorStatus: string | null }>;
  counts: { pending: number; sent: number; sentToday: number; failed: number };
  monthSent: number; monthLimit: number; sender: { email: string | null; reason: string } | null;
};
type Msg = {
  id: string; prospectId: string; step: number; toEmail: string; subject: string; body: string; status: string; error: string | null;
  fromEmail: string | null; sentAt: string | null; createdAt: string; company: string | null; website: string | null; prospectStatus: string;
  curatorVerdict: string | null; curatorComment: string | null; revision: number;
};

const L = {
  ru: {
    tabOutreach: 'Рассылка', tabLetters: 'Письма', on: 'Рассылка включена', off: 'Рассылка выключена',
    dept: 'Отдел ИИ-офиса, который ведёт рассылку', deptNone: '— выберите отдел —', deptHint: 'Пока отдел на паузе, письма не готовятся и не отправляются.', noDepts: 'В ИИ-офисе ещё нет отделов —', createDept: 'создайте отдел «Продажи»',
    offer: 'Факты о продукте и условиях', offerHint: 'Опишите продукт, подтверждённые преимущества, цены и ограничения. Это исходные факты — не готовый рекламный текст.',
    segmentOffer: 'Предложение отдела для этого сегмента', segmentOfferHint: 'ИИ-отдел подготовит предложение для этого типа бизнеса и локации на основе ваших фактов. Проверьте и отредактируйте его до запуска рассылки.',
    generateOffer: 'Подготовить предложение отдела', sendTest: 'Отправить тест себе', testSent: (email: string) => `Тестовое письмо отправлено на ${email}. Найденная компания его не получала.`,
    lang: 'Язык писем', auto: 'Авто', steps: 'Цепочка: дни от первого письма', stepsHint: 'Например 0, 4, 9 — первое письмо и два напоминания. После ответа или отписки цепочка останавливается.',
    approveFirst: 'Утверждать вручную первые', approveHint: 'писем сегмента, потом — автоматически', daily: 'Писем в день', save: 'Сохранить', saved: 'Сохранено',
    sender: 'Письма уходят с вашей почты:', noSender: 'Почта для отправки не подключена — подключите её в разделе «Почта».', connect: 'Открыть «Почта»',
    stats: 'Отправлено', today: 'сегодня', pending: 'на согласовании', failed: 'с ошибкой', month: 'за месяц',
    legal: 'В каждом письме есть ссылка «Отписаться». Отписавшимся больше не пишем никогда — ни из этой, ни из других папок. Отправка — пн–пт с 9 до 18 по часовому поясу отдела.',
    approvedOf: (a: number, n: number) => `Утверждено ${a} из ${n} — дальше письма уходят автоматически`,
    curatorApproves: 'Куратор отдела утверждает письма вместо меня', curatorOf: (n: string) => `Куратор отдела: ${n}. Он проверяет каждое письмо на согласовании; хорошие утверждает, слабые один раз отправляет на переписку, сомнительные оставляет вам.`, noCurator: 'У отдела нет куратора — назначьте его в ИИ-офисе, и он будет проверять письма и присылать отчёт по рассылке.',
    verdict: { approve: 'Куратор: можно отправлять', revise: 'Куратор: переписать', escalate: 'Куратор: решите сами' } as Record<string, string>,
    errors: { paused_bounces: 'Рассылка на паузе: слишком много недоставленных писем — проверьте адреса и включите снова.', paused_unsubs: 'Рассылка на паузе: слишком много отписок — поправьте предложение и включите снова.', no_mailbox: 'Почта не подключена — отправка остановлена.', quota: 'Квота писем на месяц исчерпана.', ai_limit: 'Исчерпан лимит задач ИИ-офиса — письма не готовятся.', ai_disabled: 'ИИ платформы отключён для вашей компании — подключите свой ключ ИИ.', ai_error: 'ИИ не ответил — повторю позже.', segment_offer_required: 'Сначала подготовьте и утвердите предложение отдела для сегмента.' } as Record<string, string>,
    filterAll: 'Все', st: { pending_approval: 'На согласовании', queued: 'В очереди', sent: 'Отправлено', failed: 'Ошибка', rejected: 'Отклонено', cancelled: 'Отменено' } as Record<string, string>,
    step: 'Письмо', approve: 'Утвердить', reject: 'Не отправлять', edit: 'Править', cancel: 'Отмена', subject: 'Тема', empty: 'Писем пока нет. Включите рассылку — отдел подготовит первые письма в течение 10 минут.',
  },
  en: {
    tabOutreach: 'Outreach', tabLetters: 'Emails', on: 'Outreach is on', off: 'Outreach is off',
    dept: 'AI office department running the outreach', deptNone: '— choose a department —', deptHint: 'While the department is paused, no emails are drafted or sent.', noDepts: 'Your AI office has no departments yet —', createDept: 'create a Sales department',
    offer: 'Product facts and terms', offerHint: 'Describe your product, verified benefits, prices and restrictions. These are source facts, not finished marketing copy.',
    segmentOffer: 'Department offer for this segment', segmentOfferHint: 'The AI department prepares an offer for this business type and location using your facts. Review and edit it before starting outreach.',
    generateOffer: 'Prepare department offer', sendTest: 'Send test to myself', testSent: (email: string) => `Test email sent to ${email}. The prospect did not receive it.`,
    lang: 'Email language', auto: 'Auto', steps: 'Sequence: days from the first email', stepsHint: 'E.g. 0, 4, 9 — the first email and two reminders. The sequence stops after a reply or an unsubscribe.',
    approveFirst: 'Approve manually the first', approveHint: 'emails of the segment, then automatic', daily: 'Emails per day', save: 'Save', saved: 'Saved',
    sender: 'Emails are sent from your mailbox:', noSender: 'No sending mailbox is connected — connect one in Email.', connect: 'Open Email',
    stats: 'Sent', today: 'today', pending: 'awaiting approval', failed: 'failed', month: 'this month',
    legal: 'Every email has an “Unsubscribe” link. Unsubscribed addresses never get another email — from this or any other folder. Sending — Mon–Fri 9:00–18:00 in the department’s time zone.',
    approvedOf: (a: number, n: number) => `Approved ${a} of ${n} — after that emails go out automatically`,
    curatorApproves: 'The department curator approves emails instead of me', curatorOf: (n: string) => `Department curator: ${n}. Checks every email awaiting approval; approves good ones, sends weak ones back for one rewrite, leaves doubtful ones to you.`, noCurator: 'The department has no curator — assign one in the AI office to check emails and get outreach reports.',
    verdict: { approve: 'Curator: OK to send', revise: 'Curator: rewrite', escalate: 'Curator: your call' } as Record<string, string>,
    errors: { paused_bounces: 'Outreach paused: too many bounced emails — check the addresses and turn it back on.', paused_unsubs: 'Outreach paused: too many unsubscribes — adjust the offer and turn it back on.', no_mailbox: 'No mailbox connected — sending stopped.', quota: 'Monthly email quota is used up.', ai_limit: 'AI office task limit reached — no new drafts.', ai_disabled: 'Platform AI is disabled for your company — connect your own AI key.', ai_error: 'AI did not respond — will retry.', segment_offer_required: 'Prepare and approve the department offer for this segment first.' } as Record<string, string>,
    filterAll: 'All', st: { pending_approval: 'Awaiting approval', queued: 'Queued', sent: 'Sent', failed: 'Failed', rejected: 'Rejected', cancelled: 'Cancelled' } as Record<string, string>,
    step: 'Email', approve: 'Approve', reject: 'Don’t send', edit: 'Edit', cancel: 'Cancel', subject: 'Subject', empty: 'No emails yet. Turn the outreach on — the department drafts the first emails within 10 minutes.',
  },
  tr: {
    tabOutreach: 'Gönderim', tabLetters: 'E-postalar', on: 'Gönderim açık', off: 'Gönderim kapalı',
    dept: 'Gönderimi yürüten yapay zekâ ofisi departmanı', deptNone: '— departman seçin —', deptHint: 'Departman duraklatıldığında e-posta hazırlanmaz ve gönderilmez.', noDepts: 'Yapay zekâ ofisinde henüz departman yok —', createDept: 'Satış departmanı oluşturun',
    offer: 'Ürün bilgileri ve koşullar', offerHint: 'Ürününüzü, doğrulanmış faydaları, fiyatları ve kısıtlamaları yazın. Bunlar hazır reklam metni değil, kaynak bilgilerdir.',
    segmentOffer: 'Bu segment için departman teklifi', segmentOfferHint: 'Yapay zekâ departmanı, verdiğiniz bilgilere göre bu iş türü ve konum için teklif hazırlar. Gönderimi başlatmadan önce kontrol edip düzenleyin.',
    generateOffer: 'Departman teklifi hazırla', sendTest: 'Kendime test gönder', testSent: (email: string) => `Test e-postası ${email} adresine gönderildi. Listedeki şirkete gitmedi.`,
    lang: 'E-posta dili', auto: 'Otomatik', steps: 'Seri: ilk e-postadan itibaren gün', stepsHint: 'Örn. 0, 4, 9 — ilk e-posta ve iki hatırlatma. Yanıt ya da abonelikten çıkış sonrası seri durur.',
    approveFirst: 'Elle onayla: ilk', approveHint: 'segment e-postası, sonra otomatik', daily: 'Günlük e-posta', save: 'Kaydet', saved: 'Kaydedildi',
    sender: 'E-postalar sizin adresinizden gider:', noSender: 'Gönderim için e-posta bağlı değil — E-posta bölümünden bağlayın.', connect: 'E-posta’yı aç',
    stats: 'Gönderilen', today: 'bugün', pending: 'onay bekliyor', failed: 'hatalı', month: 'bu ay',
    legal: 'Her e-postada “Abonelikten çık” bağlantısı var. Çıkanlara bu veya başka klasörden bir daha asla yazılmaz. Gönderim — departman saat diliminde Pzt–Cum 9:00–18:00.',
    approvedOf: (a: number, n: number) => `${n} e-postadan ${a} onaylandı — sonra e-postalar otomatik gider`,
    curatorApproves: 'Departman küratörü e-postaları benim yerime onaylasın', curatorOf: (n: string) => `Departman küratörü: ${n}. Onay bekleyen her e-postayı kontrol eder; iyileri onaylar, zayıfları bir kez yeniden yazdırır, şüphelileri size bırakır.`, noCurator: 'Departmanın küratörü yok — yapay zekâ ofisinde atayın; e-postaları kontrol eder ve gönderim raporu yollar.',
    verdict: { approve: 'Küratör: gönderilebilir', revise: 'Küratör: yeniden yaz', escalate: 'Küratör: siz karar verin' } as Record<string, string>,
    errors: { paused_bounces: 'Gönderim duraklatıldı: çok fazla iletilemeyen e-posta — adresleri kontrol edip yeniden açın.', paused_unsubs: 'Gönderim duraklatıldı: çok fazla abonelikten çıkış — teklifi düzeltip yeniden açın.', no_mailbox: 'E-posta bağlı değil — gönderim durdu.', quota: 'Aylık e-posta kotası doldu.', ai_limit: 'Yapay zekâ ofisi görev limiti doldu — yeni taslak yok.', ai_disabled: 'Şirketiniz için platform yapay zekâsı kapalı — kendi anahtarınızı bağlayın.', ai_error: 'Yapay zekâ yanıt vermedi — tekrar denenecek.', segment_offer_required: 'Önce bu segment için departman teklifini hazırlayıp onaylayın.' } as Record<string, string>,
    filterAll: 'Tümü', st: { pending_approval: 'Onay bekliyor', queued: 'Sırada', sent: 'Gönderildi', failed: 'Hata', rejected: 'Reddedildi', cancelled: 'İptal' } as Record<string, string>,
    step: 'E-posta', approve: 'Onayla', reject: 'Gönderme', edit: 'Düzenle', cancel: 'İptal', subject: 'Konu', empty: 'Henüz e-posta yok. Gönderimi açın — departman ilk e-postaları 10 dakika içinde hazırlar.',
  },
};
type T = (typeof L)['ru'];
export function useOutreachT(): T {
  const { i18n } = useTranslation();
  const l = (i18n.language || 'ru').slice(0, 2);
  return L[(l in L ? l : l === 'uk' ? 'ru' : 'en') as keyof typeof L];
}

const card = 'rounded-[12px] border border-[#e7e7e7] bg-white p-5';
const input = 'h-9 w-full rounded-lg border border-[#e7e7e7] bg-white px-2.5 text-[13px] outline-none focus:border-[#222]';
const label = 'mb-1 block text-[11px] text-[#888]';
const mono = 'font-[var(--ff-mono-ui)] text-[10px] uppercase tracking-[.08em] text-[#888]';

export function OutreachSettingsPanel({ folderId, onChanged }: { folderId: string; onChanged: () => void }) {
  const t = useOutreachT();
  const { showAlert } = useAlertModal();
  const [d, setD] = useState<Data | null>(null);
  const [s, setS] = useState<Settings | null>(null);
  const [stepsRaw, setStepsRaw] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [proposalBusy, setProposalBusy] = useState(false);
  const [testBusy, setTestBusy] = useState(false);
  const [testSent, setTestSent] = useState('');

  const apply = (x: Data) => {
    setD(x);
    setS(x.settings);
    setStepsRaw(x.settings.steps.join(', '));
  };
  useEffect(() => {
    api.get<Data>(`/prospecting/folders/${folderId}/outreach`).then(apply).catch((e) => showAlert(e?.message || 'Error', { variant: 'error' }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folderId]);

  if (!d || !s) return <div className={card}>…</div>;

  const save = async (patch?: Partial<Settings>) => {
    setBusy(true);
    setSaved(false);
    try {
      const body = { ...s, ...patch, steps: stepsRaw.split(',').map((x) => Number(x.trim())).filter((x) => Number.isFinite(x)) };
      apply(await api.put<Data>(`/prospecting/folders/${folderId}/outreach`, body));
      setSaved(true);
      onChanged();
    } catch (e: any) {
      showAlert(e?.message || 'Error', { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const generateOffer = async () => {
    setProposalBusy(true);
    setTestSent('');
    try {
      const result = await api.post<{ segmentOffer: string }>(`/prospecting/folders/${folderId}/outreach/proposal`, {
        offer: s.offer, departmentId: s.departmentId, language: s.language,
      });
      setS({ ...s, segmentOffer: result.segmentOffer });
    } catch (e: any) {
      showAlert(e?.message || 'Error', { variant: 'error' });
    } finally {
      setProposalBusy(false);
    }
  };

  const sendTest = async () => {
    setTestBusy(true);
    setTestSent('');
    try {
      const result = await api.post<{ to: string }>(`/prospecting/folders/${folderId}/outreach/test`, {
        offer: s.offer, segmentOffer: s.segmentOffer, departmentId: s.departmentId, language: s.language,
      });
      setTestSent(t.testSent(result.to));
    } catch (e: any) {
      showAlert(e?.message || 'Error', { variant: 'error' });
    } finally {
      setTestBusy(false);
    }
  };

  const dept = d.departments.find((x) => x.id === s.departmentId);
  return (
    <div className="space-y-4">
      <div className={`${card} grid grid-cols-2 gap-4 md:grid-cols-4`}>
        {[
          [t.stats, d.counts.sent, `${d.counts.sentToday} ${t.today}`],
          [t.pending, d.counts.pending, ''],
          [t.failed, d.counts.failed, ''],
          [t.month, d.monthSent, `/ ${d.monthLimit}`],
        ].map(([l, v, h], i) => (
          <div key={i}>
            <div className={mono}>{l}</div>
            <div className="mt-1 text-[26px] font-semibold leading-none tabular-nums" style={{ fontFamily: 'var(--ff-heading)' }}>{v}</div>
            {h ? <div className="mt-1 font-[var(--ff-mono-ui)] text-[10.5px] text-[#888]">{h}</div> : null}
          </div>
        ))}
      </div>

      {d.lastError && (d.settings.enabled || d.lastError.startsWith('paused_')) && (
        <div className="rounded-lg border border-[#f0d9a8] bg-[#fbf2dc] px-3 py-2 text-[12.5px] text-[#7a4a09]">{t.errors[d.lastError] || d.lastError}</div>
      )}
      {d.sender?.email ? (
        <div className="text-[12.5px] text-[#555]">{t.sender} <b className="text-[#222]">{d.sender.email}</b></div>
      ) : (
        <div className="rounded-lg border border-[#f0d9a8] bg-[#fbf2dc] px-3 py-2 text-[12.5px] text-[#7a4a09]">{t.noSender} <Link to="/email" className="underline">{t.connect}</Link></div>
      )}

      <div className={card}>
        <label className="mb-4 flex items-center gap-2">
          <input type="checkbox" checked={s.enabled} disabled={busy || (!s.enabled && (s.segmentOffer.trim().length < 30 || s.offer.trim().length < 30 || !s.departmentId))} onChange={(e) => { setS({ ...s, enabled: e.target.checked }); void save({ enabled: e.target.checked }); }} />
          <span className="text-[14px] font-medium text-[#222]">{s.enabled ? t.on : t.off}</span>
        </label>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <label>
            <span className={label}>{t.dept} *</span>
            <select className={`base-select ${input}`} value={s.departmentId || ''} onChange={(e) => setS({ ...s, departmentId: e.target.value || null })}>
              <option value="">{t.deptNone}</option>
              {d.departments.map((x) => <option key={x.id} value={x.id}>{x.name}{x.status !== 'active' ? ` (${x.status})` : ''}</option>)}
            </select>
            {!d.departments.length ? (
              <span className="mt-1 block text-[11.5px] text-[#888]">{t.noDepts} <Link to="/ai-office" className="underline">{t.createDept}</Link></span>
            ) : (
              <span className={`mt-1 block text-[11.5px] ${dept && dept.status !== 'active' ? 'text-[#7a4a09]' : 'text-[#888]'}`}>{t.deptHint}</span>
            )}
          </label>
          <label>
            <span className={label}>{t.lang}</span>
            <select className={`base-select ${input}`} value={s.language} onChange={(e) => setS({ ...s, language: e.target.value })}>
              <option value="auto">{t.auto} ({d.autoLanguage.toUpperCase()})</option>
              {['ru', 'en', 'tr', 'uk', 'de'].map((x) => <option key={x} value={x}>{x.toUpperCase()}</option>)}
            </select>
          </label>
        </div>

        <label className="mt-3 block">
          <span className={label}>{t.offer} *</span>
          <textarea className="min-h-[120px] w-full rounded-lg border border-[#e7e7e7] p-2.5 text-[13px] outline-none focus:border-[#222]" value={s.offer} onChange={(e) => setS({ ...s, offer: e.target.value })} />
          <span className="mt-1 block text-[11.5px] text-[#888]">{t.offerHint}</span>
        </label>

        <label className="mt-3 block">
          <span className={label}>{t.segmentOffer} *</span>
          <textarea className="min-h-[120px] w-full rounded-lg border border-[#e7e7e7] p-2.5 text-[13px] outline-none focus:border-[#222]" value={s.segmentOffer} onChange={(e) => { setS({ ...s, segmentOffer: e.target.value }); setTestSent(''); }} />
          <span className="mt-1 block text-[11.5px] text-[#888]">{t.segmentOfferHint}</span>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <button type="button" className="btn-secondary btn-sm" disabled={proposalBusy || s.offer.trim().length < 30 || !s.departmentId} onClick={() => void generateOffer()}>
              {proposalBusy ? '…' : t.generateOffer}
            </button>
            <button type="button" className="btn-secondary btn-sm" disabled={testBusy || s.offer.trim().length < 30 || s.segmentOffer.trim().length < 30 || !s.departmentId || !d.sender?.email} onClick={() => void sendTest()}>
              {testBusy ? '…' : t.sendTest}
            </button>
            {testSent && <span className="text-[12px] text-[#175c3d]">{testSent}</span>}
          </div>
        </label>

        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
          <label>
            <span className={label}>{t.steps}</span>
            <input className={input} value={stepsRaw} onChange={(e) => setStepsRaw(e.target.value)} />
            <span className="mt-1 block text-[11.5px] text-[#888]">{t.stepsHint}</span>
          </label>
          <label>
            <span className={label}>{t.approveFirst}</span>
            <input type="number" min={0} max={100} className={input} value={s.approveFirst} onChange={(e) => setS({ ...s, approveFirst: Math.max(0, Number(e.target.value) || 0) })} />
            <span className="mt-1 block text-[11.5px] text-[#888]">{t.approveHint}</span>
          </label>
          <label>
            <span className={label}>{t.daily}</span>
            <select className={`base-select ${input}`} value={s.dailyLimit} onChange={(e) => setS({ ...s, dailyLimit: Number(e.target.value) })}>
              {[5, 10, 20, 30, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        </div>
        {s.approveFirst > 0 && <div className="mt-3 text-[12px] text-[#555]">{t.approvedOf(Math.min(d.approvedCount, s.approveFirst), s.approveFirst)}</div>}
        {dept && (dept.curatorId ? (
          <div className="mt-3">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={s.curatorApproves} onChange={(e) => setS({ ...s, curatorApproves: e.target.checked })} />
              <span className="text-[13px] text-[#222]">{t.curatorApproves}</span>
            </label>
            <span className="mt-1 block text-[11.5px] text-[#888]">{t.curatorOf(dept.curatorName || '')}</span>
          </div>
        ) : (
          <div className="mt-3 text-[11.5px] text-[#888]">{t.noCurator} <Link to="/ai-office" className="underline">AI office</Link></div>
        ))}

        <div className="mt-5 flex items-center gap-3">
          <button type="button" className="btn-primary" disabled={busy} onClick={() => void save()}>{t.save}</button>
          {saved && <span className="text-[12.5px] text-[#175c3d]">{t.saved}</span>}
        </div>
        <p className="mt-4 max-w-[720px] text-[12px] text-[#888]">{t.legal}</p>
      </div>
    </div>
  );
}

export function OutreachLettersPanel({ folderId, onChanged }: { folderId: string; onChanged: () => void }) {
  const t = useOutreachT();
  const { showAlert } = useAlertModal();
  const [rows, setRows] = useState<Msg[] | null>(null);
  const [status, setStatus] = useState('');
  const [edit, setEdit] = useState<{ id: string; subject: string; body: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setRows(await api.get<Msg[]>(`/prospecting/folders/${folderId}/messages`, { params: { status: status || undefined } }));
  }, [folderId, status]);
  useEffect(() => {
    void load().catch((e) => showAlert(e?.message || 'Error', { variant: 'error' }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  const act = async (id: string, kind: 'approve' | 'reject', body?: { subject: string; body: string }) => {
    setBusy(id);
    try {
      await api.post(`/prospecting/messages/${id}/${kind}`, body || {});
      setEdit(null);
      await load();
      onChanged();
    } catch (e: any) {
      showAlert(e?.message || 'Error', { variant: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const tone = (st: string) =>
    st === 'sent' ? 'border-[#c5e3d2] bg-[#eaf4ee] text-[#175c3d]'
      : st === 'pending_approval' ? 'border-[#f0d9a8] bg-[#fbf2dc] text-[#7a4a09]'
        : st === 'failed' ? 'border-[#f0c8cf] bg-[#fbecef] text-[#9a1f31]'
          : st === 'queued' ? 'border-[#bcd0e6] bg-[#eef3f9] text-[#1769d1]'
            : 'border-[#e7e7e7] bg-[#f5f5f5] text-[#555]';

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {['', 'pending_approval', 'queued', 'sent', 'failed', 'rejected', 'cancelled'].map((k) => (
          <button key={k || 'all'} type="button" onClick={() => setStatus(k)}
            className={`rounded-full px-3 py-1 text-[12px] ${status === k ? 'bg-[#222] text-white' : 'text-[#555] hover:bg-[#f1f3f8]'}`}>
            {k ? t.st[k] : t.filterAll}
          </button>
        ))}
      </div>
      {rows === null && <div className={card}>…</div>}
      {rows?.length === 0 && <div className={`${card} text-center text-[13px] text-[#888]`}>{t.empty}</div>}
      {rows?.map((m) => (
        <div key={m.id} className={card}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="text-[14px] font-medium text-[#222]">{m.company || m.toEmail}</div>
              <div className="text-[12px] text-[#888]">{m.toEmail} · {t.step} {m.step}{m.sentAt ? ` · ${new Date(m.sentAt).toLocaleString()}` : ''}</div>
            </div>
            <span className={`rounded-md border px-2 py-0.5 text-[11px] ${tone(m.status)}`}>{t.st[m.status] || m.status}</span>
          </div>
          {edit?.id === m.id ? (
            <div className="mt-3 space-y-2">
              <label className="block"><span className={label}>{t.subject}</span><input className={input} value={edit.subject} onChange={(e) => setEdit({ ...edit, subject: e.target.value })} /></label>
              <textarea className="min-h-[180px] w-full rounded-lg border border-[#e7e7e7] p-2.5 text-[13px] outline-none focus:border-[#222]" value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} />
            </div>
          ) : (
            <div className="mt-3">
              <div className="text-[13px] font-medium text-[#222]">{m.subject}</div>
              <div className="mt-1 whitespace-pre-wrap text-[13px] leading-6 text-[#555]">{m.body}</div>
            </div>
          )}
          {m.error && <div className="mt-2 text-[12px] text-[#9a1f31]">{m.error}</div>}
          {m.curatorVerdict && m.status === 'pending_approval' && (
            <div className={`mt-2 rounded-lg border px-3 py-2 text-[12px] ${m.curatorVerdict === 'approve' ? 'border-[#c5e3d2] bg-[#eaf4ee] text-[#175c3d]' : 'border-[#f0d9a8] bg-[#fbf2dc] text-[#7a4a09]'}`}>
              <b>{t.verdict[m.curatorVerdict] || m.curatorVerdict}</b>{m.curatorComment ? ` — ${m.curatorComment}` : ''}
            </div>
          )}
          {m.status === 'pending_approval' && (
            <div className="mt-3 flex flex-wrap gap-2">
              {edit?.id === m.id ? (
                <>
                  <button type="button" className="btn-primary btn-sm" disabled={busy === m.id} onClick={() => void act(m.id, 'approve', { subject: edit.subject, body: edit.body })}>{t.approve}</button>
                  <button type="button" className="btn-secondary btn-sm" onClick={() => setEdit(null)}>{t.cancel}</button>
                </>
              ) : (
                <>
                  <button type="button" className="btn-primary btn-sm" disabled={busy === m.id} onClick={() => void act(m.id, 'approve')}>{t.approve}</button>
                  <button type="button" className="btn-secondary btn-sm" onClick={() => setEdit({ id: m.id, subject: m.subject, body: m.body })}>{t.edit}</button>
                  <button type="button" className="btn-ghost btn-sm" disabled={busy === m.id} onClick={() => void act(m.id, 'reject')}>{t.reject}</button>
                </>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
