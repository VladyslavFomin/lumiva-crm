/**
 * Редактор поста (Claude Design marketing-smm-aura.html → Editor): каналы, ИИ-подготовка, общий текст + свой
 * под каждую сеть со счётчиком по лимиту сети, медиа с согласованием каждой картинки (загрузка, видео, ИИ, Canva),
 * время по каналам, превью «как в ленте», история и действия по статусу
 * (черновик → согласование → одобрен/в расписании → опубликован).
 */
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useAlertModal } from '../../contexts/AlertModalContext';
import { getSession } from '../../auth/session';
import { BrandCardPanel, type BrandCardOpts } from './BrandCardPanel';
import { CanvaPicker } from './CanvaPicker';
import { MediaLibraryPicker } from './MediaLibraryPicker';
import { DateInput } from '../../components/ui/DateInput';
import { TimeInput } from '../../components/ui/TimeInput';
import {
  contentApi,
  type Analytics,
  type CanvaPreset,
  type CanvaStatus,
  type GammaDimensions,
  type GammaImages,
  type GammaJob,
  type GammaStatus,
  type ContentChannel,
  type ContentPlan,
  type ContentPost,
  type MediaItem,
  type PostFormat,
  type SavePostBody,
} from '../../api/content';
import { fmtDateTime, fromLocalInput, localeOf, toLocalInput } from './smmShared';
import { Ic, Net, NET, Phone, Status, sx, Thumb, TONE, useToast } from './smmAura';

type VariantDraft = { channelId: string; text: string; publishAt: string };

export const canApproveContent = () => ['owner', 'admin', 'manager'].includes(String(getSession()?.user?.role || '').toLowerCase());

const VTONE: Record<string, string> = { pending: '', scheduled: 'info', publishing: 'warn', published: 'ok', failed: 'err', skipped: '' };

export function PostEditorDrawer({
  postId,
  initial,
  channels,
  plans,
  posts,
  onClose,
  onSaved,
  onOpenPost,
}: {
  postId: string | null;
  initial?: { publishAt?: string; channelIds?: string[]; planId?: string | null };
  channels: ContentChannel[];
  plans: ContentPlan[];
  /** все посты — для подсказок рубрик в блоке ИИ */
  posts?: ContentPost[];
  onClose: () => void;
  onSaved: (p: ContentPost | null) => void;
  /** открыть другой пост в этом же редакторе (после «Копия» / A/B) */
  onOpenPost?: (id: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.smm2.editor.${key}`, o) as string;
  const a = (key: string, o?: Record<string, unknown>) => t(`crm.smm2.aura.${key}`, o) as string;
  const locale = localeOf(i18n.language);
  const toast = useToast();
  const { showAlert, showConfirm, showPrompt } = useAlertModal();
  const approver = canApproveContent();
  const [post, setPost] = useState<ContentPost | null>(null);
  const [loading, setLoading] = useState(!!postId);
  const [busy, setBusy] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const [title, setTitle] = useState('');
  const [rubric, setRubric] = useState('');
  const [format, setFormat] = useState<PostFormat>('post');
  const [text, setText] = useState('');
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [canva, setCanva] = useState<CanvaStatus | null>(null);
  const [canvaPick, setCanvaPick] = useState<'designs' | 'templates' | null>(null);
  const [canvaPreset, setCanvaPreset] = useState<CanvaPreset>('square');
  const [gamma, setGamma] = useState<GammaStatus | null>(null);
  const [gammaJob, setGammaJob] = useState<GammaJob | null>(null);
  const [gammaDims, setGammaDims] = useState<GammaDimensions>('4x5');
  const [gammaCards, setGammaCards] = useState(1);
  const [gammaImages, setGammaImages] = useState<GammaImages>('ai');
  const [bestTimes, setBestTimes] = useState<Analytics['bestTimes']>({});
  // бренд-накладка (SMM → Каналы → Бренд-кит)
  const [brandOn, setBrandOn] = useState(false);
  // какая картинка настраивается в «Бренд-карточке» (клик по миниатюре)
  const [selIdx, setSelIdx] = useState(0);
  const [moreSrc, setMoreSrc] = useState(false);
  // выбор из «Медиа»
  const [libOpen, setLibOpen] = useState(false);
  // рубрики владельца (Контент-план → Баланс рубрик) — подсказки в поле «Рубрика»
  const [rubricNames, setRubricNames] = useState<string[]>([]);
  useEffect(() => {
    contentApi
      .settings()
      .then((s) => setRubricNames(s.rubrics.map((r) => r.name)))
      .catch(() => setRubricNames([]));
  }, []);
  // живое превью бренд-карточки — подставляется в телефон «как в ленте» вместо выбранной картинки
  const [brandPv, setBrandPv] = useState<string | null>(null);
  useEffect(() => {
    contentApi.brandKit().then((x) => setBrandOn(x.enabled)).catch(() => setBrandOn(false));
    contentApi.canvaStatus().then(setCanva).catch(() => setCanva(null));
    contentApi
      .gammaStatus()
      .then((g) => {
        setGamma(g);
        setGammaDims(g.dimensions || '4x5');
      })
      .catch(() => setGamma(null));
    contentApi
      .analytics(7)
      .then((r) => setBestTimes(r.bestTimes || {}))
      .catch(() => setBestTimes({}));
  }, []);
  const [planId, setPlanId] = useState<string | null>(initial?.planId ?? null);
  const [variants, setVariants] = useState<VariantDraft[]>(() =>
    (initial?.channelIds || []).map((id) => ({ channelId: id, text: '', publishAt: initial?.publishAt ? toLocalInput(initial.publishAt) : '' })),
  );
  const [active, setActive] = useState<string>('main');
  const [pv, setPv] = useState<string | null>(null);
  const [brief, setBrief] = useState('');
  const [withImage, setWithImage] = useState(true);
  // Reels = одно видео: картинки ИИ не нужны, блок медиа принимает только видео
  const isReel = format === 'reel';
  const isStory = format === 'story';
  const phoneMedia = useMemo(
    () => (brandPv && media[selIdx]?.kind === 'image' ? media.map((m, i) => (i === selIdx ? { ...m, url: brandPv } : m)) : brandPv && !media.length ? [{ url: brandPv, kind: 'image' as const, approved: null }] : media),
    [brandPv, media, selIdx],
  );
  // сторис — вертикальная: размеры Canva/Gamma сразу 9:16
  useEffect(() => {
    if (!isStory) return;
    setCanvaPreset('story');
    setGammaDims('9x16');
  }, [isStory]);
  const [imgPrompt, setImgPrompt] = useState('');
  const [step, setStep] = useState(-1);
  const [typing, setTyping] = useState(false);
  const [note, setNote] = useState('');
  const [comment, setComment] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);
  const titleRef = useRef<HTMLTextAreaElement | null>(null);
  // высота заголовка по тексту
  useEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [title, loading]);
  const chById = useMemo(() => new Map(channels.map((c) => [c.id, c])), [channels]);

  const close = () => {
    if (busy) return;
    setClosing(true);
    setTimeout(onClose, 330);
  };

  const fill = (p: ContentPost) => {
    setPost(p);
    setTitle(p.title || '');
    setRubric(p.rubric || '');
    setFormat(p.format);
    setText(p.text || '');
    setMedia(p.media || []);
    setSelIdx((cur) => {
      const ms = p.media || [];
      if (ms[cur]?.kind === 'image') return cur;
      const b = ms.findIndex((m) => m.brand);
      return b >= 0 ? b : 0;
    });
    setPlanId(p.planId);
    setVariants(p.variants.map((v) => ({ channelId: v.channelId, text: v.text || '', publishAt: toLocalInput(v.publishAt) })));
  };

  useEffect(() => {
    if (!postId) return;
    contentApi
      .post(postId)
      .then(fill)
      .catch((e) => showAlert(e?.message || k('loadError'), { variant: 'error' }))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postId]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && !canvaPick && !libOpen && close();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, canvaPick, libOpen]);

  // пока пост в очереди, обновляем статус сами: иначе после выхода остаются кнопки «Опубликовать»/«Сохранить»
  const queued = !!post && (post.status === 'scheduled' || post.variants.some((v) => v.status === 'publishing'));
  useEffect(() => {
    if (!queued || !post) return;
    const soon = post.variants.some((v) => v.status === 'publishing' || (v.status === 'scheduled' && v.publishAt && new Date(v.publishAt).getTime() - Date.now() < 120_000));
    if (!soon) return;
    const tm = window.setInterval(() => {
      if (busy) return;
      contentApi
        .post(post.id)
        .then((fresh) => {
          // статусы и ошибки каналов (в т.ч. «повторим через 5 минут») — сразу; форму не трогаем, пока пост не вышел
          setPost(fresh);
          if (['published', 'partial', 'failed'].includes(fresh.status)) {
            fill(fresh);
            onSaved(fresh);
            toast(fresh.status === 'published' ? k('justPublished') : fresh.status === 'partial' ? k('partlyPublished') : k('publishFailed'));
          }
        })
        .catch(() => undefined);
    }, 8000);
    return () => window.clearInterval(tm);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queued, post?.id, post?.status, busy]);

  const published = post?.status === 'published';
  const locked = published || !!post?.variants.some((v) => v.status === 'publishing');
  const status = post?.status ?? 'draft';

  const toggleChannel = (id: string) =>
    setVariants((cur) =>
      cur.some((v) => v.channelId === id) ? cur.filter((v) => v.channelId !== id) : [...cur, { channelId: id, text: '', publishAt: cur[0]?.publishAt || '' }],
    );
  const setVar = (id: string, patch: Partial<VariantDraft>) => setVariants((cur) => cur.map((v) => (v.channelId === id ? { ...v, ...patch } : v)));
  const setAllTimes = (val: string) => setVariants((cur) => cur.map((v) => ({ ...v, publishAt: val })));

  const body = (): SavePostBody => ({
    title,
    rubric: rubric || null,
    format: media.length > 1 && format === 'post' ? 'carousel' : format,
    text,
    media,
    planId,
    variants: variants.map((v) => ({ channelId: v.channelId, text: v.text.trim() ? v.text : null, publishAt: fromLocalInput(v.publishAt) })),
  });

  const run = async (label: string, fn: () => Promise<ContentPost | null | void>, okMsg?: string) => {
    setBusy(label);
    try {
      const r = await fn();
      if (r) fill(r);
      if (okMsg) toast(okMsg);
      onSaved(r || null);
      return r;
    } catch (e: any) {
      if ((e?.code === 'POST_PUBLISHED' || e?.code === 'POST_PUBLISHING') && post) {
        // пост уже вышел (или выходит) — это не ошибка: подтягиваем свежий пост и говорим как есть
        const fresh = await contentApi.post(post.id).catch(() => null);
        if (fresh) {
          fill(fresh);
          onSaved(fresh);
        }
        toast(e.code === 'POST_PUBLISHED' ? k('alreadyPublished') : k('nowPublishing'));
        return null;
      }
      showAlert(e?.message || k('saveError'), { variant: 'error' });
      return null;
    } finally {
      setBusy(null);
    }
  };

  const save = () => run('save', () => (post ? contentApi.update(post.id, body()) : contentApi.create(body())), k('saved'));
  // Canva работает с сохранённым постом: сначала сохраняем правки, потом экспорт/автозаполнение
  const canvaRun = (label: string, fn: (id: string) => Promise<ContentPost>, okMsg?: string) =>
    run(
      label,
      async () => {
        if (!post) return null;
        await contentApi.update(post.id, body());
        return fn(post.id);
      },
      okMsg,
    );
  const openInCanva = async () => {
    if (!post) return;
    setBusy('canva');
    try {
      await contentApi.update(post.id, body());
      const r = await contentApi.canvaOpen(post.id, canvaPreset);
      window.location.href = r.editUrl;
    } catch (e: any) {
      showAlert(e?.message || k('saveError'), { variant: 'error' });
      setBusy(null);
    }
  };
  // Gamma: последнее задание поста; пока идёт — опрашиваем, готово — подтягиваем картинки в пост
  const postIdForGamma = post?.id ?? null;
  useEffect(() => {
    if (!postIdForGamma || !gamma?.connected) return;
    let alive = true;
    // у нового поста задания ещё нет (404) — не затираем только что запущенное
    contentApi
      .gammaJob(postIdForGamma)
      .then((j) => alive && setGammaJob((cur) => (cur && cur.createdAt > j.createdAt ? cur : j)))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [postIdForGamma, gamma?.connected]);
  useEffect(() => {
    if (!postIdForGamma || gammaJob?.status !== 'pending') return;
    const timer = window.setInterval(async () => {
      const j = await contentApi.gammaJob(postIdForGamma).catch(() => null);
      if (!j || j.status === 'pending') return;
      setGammaJob(j);
      if (j.status === 'done') {
        const fresh = await contentApi.post(postIdForGamma).catch(() => null);
        if (fresh) {
          // только медиа и формат — несохранённый текст не трогаем
          setMedia(fresh.media || []);
          setFormat(fresh.format);
          onSaved(fresh);
        }
        toast(k('gammaDone', { n: j.images }));
      } else {
        showAlert(j.error || k('gammaFailed'), { variant: 'error' });
      }
    }, 8000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postIdForGamma, gammaJob?.status]);
  // бренд: карточка/накладка на выбранную картинку (или новая карточка) / новая картинка ИИ в стиле бренда + накладка
  const runBrand = async (mode: 'overlay' | 'regen', o: BrandCardOpts) => {
    setBusy(mode === 'overlay' ? 'brand' : 'brandRegen');
    try {
      const saved = post ? await contentApi.update(post.id, body()) : await contentApi.create(body());
      const ms = saved.media || [];
      const index = o.index != null && ms[o.index]?.kind === 'image' ? o.index : undefined;
      const opts = { index, layout: o.layout, headline: o.headline.trim(), sub: o.sub.trim(), kicker: o.kicker.trim(), badge: o.badge.trim(), figure: o.figure, fit: o.fit, fx: o.fx, fy: o.fy, pos: o.pos };
      const r = mode === 'overlay' ? await contentApi.postBrand(saved.id, opts) : await contentApi.postBrandRegenerate(saved.id, { ...opts, layout: o.layout === 'photo' ? undefined : o.layout, prompt: imgPrompt.trim() || undefined });
      // новая карточка встаёт первой — на неё и переключаемся
      setSelIdx(index ?? 0);
      fill(r);
      onSaved(r);
      toast(k('brandDone'));
    } catch (e: any) {
      showAlert(e?.message || k('saveError'), { variant: 'error' });
    } finally {
      setBusy(null);
    }
  };
  // картинка по описанию в Canva (ИИ-кредиты Canva клиента); новый пост сначала сохраняется
  const CANVA_ASPECT: Record<CanvaPreset, string> = { square: 'square', portrait: 'portrait_4_5', story: 'portrait', landscape: 'landscape' };
  const genCanvaImage = async () => {
    setBusy('canvaGen');
    try {
      const saved = post ? await contentApi.update(post.id, body()) : await contentApi.create(body());
      const r = await contentApi.canvaGenerateImage(saved.id, imgPrompt.trim(), CANVA_ASPECT[canvaPreset] || 'portrait_4_5');
      fill(r);
      onSaved(r);
      toast(k('canvaImported'));
    } catch (e: any) {
      showAlert(e?.message || k('saveError'), { variant: 'error' });
    } finally {
      setBusy(null);
    }
  };

  // новый пост сначала сохраняется (черновиком), дальше — как у сохранённого
  const runGamma = async () => {
    setBusy('gamma');
    try {
      const saved = post ? await contentApi.update(post.id, body()) : await contentApi.create(body());
      fill(saved);
      onSaved(saved);
      const j = await contentApi.gammaGenerate(saved.id, { dimensions: gammaDims, cards: gammaCards, images: gammaImages });
      setGammaJob(j);
      toast(k('gammaStarted'));
    } catch (e: any) {
      showAlert(e?.message || k('gammaFailed'), { variant: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const saveThen = async (fn: (id: string) => Promise<ContentPost>, label: string, ok: string) => {
    const saved = await run('save', () => (post ? contentApi.update(post.id, body()) : contentApi.create(body())));
    if (saved) await run(label, () => fn(saved.id), ok);
  };

  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy('upload');
    try {
      const added: MediaItem[] = [];
      for (const f of Array.from(files).slice(0, 10 - media.length)) {
        if (f.type.startsWith('video/')) {
          // пост с видео = одно видео: заменяем картинки
          setUploadPct(0);
          const v = await contentApi.uploadVideo(f, (x) => setUploadPct(Math.round(x * 100)));
          setUploadPct(null);
          setMedia([v]);
          if (format === 'carousel') setFormat('post');
          return;
        }
        const r = await contentApi.uploadMedia(f);
        added.push({ url: r.url, kind: 'image', approved: null });
      }
      setMedia((m) => [...m.filter((x) => x.kind !== 'video'), ...added]);
    } catch (e: any) {
      showAlert(e?.message || k('uploadError'), { variant: 'error' });
    } finally {
      setBusy(null);
      setUploadPct(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  /** Из «Медиа»: сервер копирует файлы в пост; видео = пост с одним видео (как при загрузке). */
  const pickFromLibrary = async (ids: string[]) => {
    setBusy('library');
    try {
      const r = await contentApi.fromLibrary(ids);
      const video = r.items.find((x) => x.kind === 'video');
      if (video) {
        setMedia([video]);
        if (format === 'carousel') setFormat('post');
      } else {
        const start = media.filter((x) => x.kind !== 'video').length;
        setMedia((m) => [...m.filter((x) => x.kind !== 'video'), ...r.items].slice(0, 10));
        // первое добавленное фото — сразу в «Бренд-карточку»
        setSelIdx(start);
      }
      setLibOpen(false);
      toast(r.skipped.length ? k('lib.addedSkipped', { n: r.items.length, names: r.skipped.join(', ') }) : k('lib.added', { count: r.items.length }));
    } catch (e: any) {
      showAlert(e?.message || k('uploadError'), { variant: 'error' });
    } finally {
      setBusy(null);
    }
  };

  // каналы со своим языком (Правила канала → Язык) среди выбранных
  const langChans = variants.map((v) => chById.get(v.channelId)).filter((c): c is ContentChannel => !!c && !!c.rules?.lang);
  /** Перевод основного текста в варианты каналов с языком: сохраняем пост, переводим, подтягиваем варианты. */
  const translate = async () => {
    const empty = langChans.every((c) => !variants.find((v) => v.channelId === c.id)?.text.trim());
    const overwrite = !empty && (await showConfirm(k('translateOverwrite'), { confirmLabel: k('translateOverwriteYes'), cancelLabel: k('translateOnlyEmpty') }));
    await run('translate', async () => {
      const saved = post ? await contentApi.update(post.id, body()) : await contentApi.create(body());
      const r = await contentApi.translatePost(saved.id, overwrite);
      toast(r.translated ? k('translated', { count: r.translated }) : k('translatedNone'));
      return r.post;
    });
  };

  const genImage = async () => {
    const prompt = imgPrompt.trim() || brief.trim() || text.slice(0, 400);
    if (!prompt) return showAlert(k('needPrompt'), { variant: 'error' });
    setBusy('image');
    try {
      const r = await contentApi.image(prompt, isStory ? '1024x1792' : undefined);
      if (r.error) throw new Error(r.error === 'provider_quota' ? k('quota') : r.error);
      setMedia((m) => [...m, { url: r.url, kind: 'image', approved: null }]);
    } catch (e: any) {
      showAlert(e?.message || k('aiError'), { variant: 'error' });
    } finally {
      setBusy(null);
    }
  };

  /** Текст от ИИ появляется постепенно — как в макете; шаги показывают, что делает ИИ, пока ждём ответ. */
  const reveal = (full: string) =>
    new Promise<void>((done) => {
      setTyping(true);
      let i = 0;
      const step3 = Math.max(3, Math.ceil(full.length / 90));
      const iv = setInterval(() => {
        i += step3;
        setText(full.slice(0, i));
        if (i >= full.length) {
          clearInterval(iv);
          setTyping(false);
          done();
        }
      }, 18);
    });
  const compose = async () => {
    if (busy) return;
    if (!brief.trim()) return showAlert(k('needBrief'), { variant: 'error' });
    if (!variants.length) return showAlert(k('pickChannels'), { variant: 'error' });
    setBusy('compose');
    setStep(0);
    const t1 = setTimeout(() => setStep(1), 900);
    const t2 = setTimeout(() => setStep(2), 1800);
    try {
      // текст и картинка — отдельными запросами: вместе они не укладывались в минуту прокси (504)
      const wantImage = withImage && !isReel;
      const r = await contentApi.compose({ brief, channelIds: variants.map((v) => v.channelId), format, withImage: false, imagePrompt: imgPrompt || undefined, lang: i18n.language });
      clearTimeout(t1);
      clearTimeout(t2);
      setStep(2);
      if (r.title && !title) setTitle(r.title);
      setVariants((cur) => cur.map((v) => ({ ...v, text: r.variants[v.channelId] ?? v.text })));
      if (r.media?.length) setMedia((m) => [...m, ...r.media]);
      if (r.imagePrompt) setImgPrompt(r.imagePrompt);
      if (r.text) await reveal(r.text);
      setStep(3);
      if (wantImage) {
        setBusy('image');
        try {
          const img = await contentApi.image((imgPrompt || r.imagePrompt || brief).trim(), isStory ? '1024x1792' : undefined);
          if (img.error) throw new Error(img.error === 'provider_quota' ? k('quota') : img.error);
          setMedia((m) => [...m, { url: img.url, kind: 'image', approved: null }]);
        } catch (e: any) {
          showAlert(`${k('imageFailed')}: ${e?.message || k('aiError')}`, { variant: 'error' });
        }
      }
    } catch (e: any) {
      clearTimeout(t1);
      clearTimeout(t2);
      setStep(-1);
      showAlert(e?.message || k('aiError'), { variant: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const reviewImage = async (i: number, ok: boolean) => {
    const cur = media[i]?.approved;
    if (!post) {
      setMedia((m) => m.map((x, j) => (j === i ? { ...x, approved: cur === ok ? null : ok } : x)));
      return;
    }
    let why = '';
    if (!ok) {
      why = (await showPrompt({ title: k('rejectImage'), label: k('imageWhy'), confirmLabel: k('rejectImage'), cancelLabel: k('cancel') })) || '';
      if (!why.trim()) return;
    }
    await run('media', () => contentApi.mediaReview(post.id, i, ok, why));
  };

  const activeVar = variants.find((v) => v.channelId === active);
  const activeCh = activeVar ? chById.get(activeVar.channelId) : null;
  const curText = activeVar ? activeVar.text || text : text;
  // лимит: у вкладки сети — её лимит, у общего текста — самый строгий из выбранных
  const limits = variants.map((v) => chById.get(v.channelId)?.caps?.maxText).filter((x): x is number => !!x);
  const limit = activeCh?.caps?.maxText ?? (limits.length ? Math.min(...limits) : null);
  const over = !!limit && curText.length > limit;
  const hashCount = (curText.match(/#[^\s#]+/g) || []).length;
  const pvId = pv && variants.some((v) => v.channelId === pv) ? pv : variants[0]?.channelId;
  const pvCh = pvId ? chById.get(pvId) : null;
  const pvText = (pvId && variants.find((v) => v.channelId === pvId)?.text) || text;
  const sug = useMemo(() => [...new Set((posts || []).map((p) => p.rubric).filter(Boolean) as string[])].slice(0, 3), [posts]);
  const DOW = ['', ...[1, 2, 3, 4, 5, 6, 7].map((d) => t(`crm.smm2.analytics.dow.${d}`) as string)];
  const best = pvCh ? bestTimes[pvCh.network]?.[0] : null;
  const steps = [a('ed.step1'), a('ed.step2'), a('ed.step3')];

  const wrap = (inner: ReactNode) =>
    createPortal(
      <div className="sa-shell sa-portal">
        <div className={sx('sa-back', closing && 'closing')} onMouseDown={(e) => e.target === e.currentTarget && close()}>
          {inner}
        </div>
      </div>,
      document.body,
    );

  if (loading)
    return wrap(
      <div className="sa-drawer" role="dialog" aria-label={k('title')}>
        <div className="sa-empty">{a('loading')}</div>
      </div>,
    );

  return wrap(
    <div className="sa-drawer" role="dialog" aria-label={k('title')}>
      <div className="sa-dhd">
        <div style={{ flex: 1 }}>
          <div className="k">
            {post ? (
              <>
                <Status tone={TONE[status]} label={t(`crm.smm2.status.${status}`)} />
                {post.source !== 'manual' ? (
                  <span className="sa-src">
                    <Ic n="spark" s={11} />
                    {a(`src.${post.source}`)}
                  </span>
                ) : null}
                {post.abLabel ? <span className="sa-src">{k('abBadge', { label: post.abLabel })}</span> : null}
                {post.ownerHold && ['review', 'draft', 'changes'].includes(post.status) ? <span className="sa-src sa-hold">{k('ownerHold')}</span> : null}
              </>
            ) : (
              k('kickerNew')
            )}
          </div>
          {/* заголовок переносится по строкам (на телефоне длинный не помещается в одну) */}
          <textarea
            ref={titleRef}
            rows={1}
            value={title}
            onChange={(e) => setTitle(e.target.value.replace(/\n/g, ' '))}
            onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
            placeholder={k('titlePlaceholder')}
            autoFocus={!post}
            disabled={locked}
          />
        </div>
        <button type="button" className="sa-rb" onClick={close} aria-label={k('close')}>
          <Ic n="x" />
        </button>
      </div>

      {post?.reviewNote && ['changes', 'rejected'].includes(status) ? (
        <div className="sa-note sa-dnote">
          <b>{k('reviewNote')}</b> {post.reviewNote}
        </div>
      ) : null}

      <div className="sa-dbody">
        <div className="sa-dmain">
          {/* каналы */}
          <div className="sa-sec" style={{ ['--i' as any]: 0 }}>
            <div className="sa-sec-h">
              {k('channels')} <span>{a('ed.selected', { n: variants.length })}</span>
            </div>
            {channels.length ? (
              <div className="sa-pick">
                {channels.map((c) => {
                  const on = variants.some((v) => v.channelId === c.id);
                  return (
                    <button key={c.id} type="button" className={on ? 'on' : ''} disabled={locked || !c.enabled} onClick={() => toggleChannel(c.id)} title={NET[c.network].n}>
                      <Net k={c.network} s={28} st={c.status !== 'ok' ? 'err' : null} />
                      {c.accountName}
                      <span className="ck">{on ? <Ic n="check" s={10} w={3} /> : null}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="sa-hint">{k('noChannels')}</p>
            )}
          </div>

          {/* ИИ */}
          {!locked ? (
            <div className={sx('sa-ai sa-sec', busy === 'compose' && 'busy')} style={{ ['--i' as any]: 1, background: 'var(--inv)', borderColor: 'var(--inv)' }}>
              <div className="sa-ai-h">
                <Ic n="spark" s={18} />
                {a('ed.aiTitle')}
                <span>{a('ed.aiSub')}</span>
              </div>
              <div className="sa-ai-row">
                <input value={brief} onChange={(e) => setBrief(e.target.value)} placeholder={k('briefPlaceholder')} onKeyDown={(e) => e.key === 'Enter' && void compose()} />
                <button type="button" className="sa-ai-go" onClick={() => void compose()} disabled={!!busy}>
                  <Ic n="bolt" s={14} />
                  {busy === 'compose' ? k('composing') : step === 3 ? a('ed.again') : a('ed.generate')}
                </button>
              </div>
              {step < 0 ? (
                <div className="sa-ai-sug">
                  {sug.map((s) => (
                    <button key={s} type="button" onClick={() => setBrief(s)}>
                      {s}
                    </button>
                  ))}
                  {isReel ? (
                    <span className="sa-ai-img">{k('reelAiHint')}</span>
                  ) : (
                    <label className="sa-ai-img">
                      <input type="checkbox" className="lv-native" checked={withImage} onChange={(e) => setWithImage(e.target.checked)} /> {k('withImage')}
                    </label>
                  )}
                </div>
              ) : (
                <div className="sa-steps">
                  {steps.map((s, i) => (
                    <div key={i} className={step > i || step === 3 ? 'done' : step === i ? 'cur' : ''}>
                      <i>{step > i || step === 3 ? <Ic n="check" s={9} w={3.4} /> : null}</i>
                      {s}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : null}

          {/* текст */}
          <div className="sa-sec" style={{ ['--i' as any]: 2 }}>
            <div className="sa-sec-h">
              {a('ed.text')} <span>{a('ed.textSub')}</span>
            </div>
            <div className="sa-vt">
              <button type="button" className={active === 'main' || !activeVar ? 'on' : ''} onClick={() => setActive('main')}>
                {k('mainText')}
              </button>
              {variants.map((v) => {
                const c = chById.get(v.channelId);
                if (!c) return null;
                return (
                  <button key={v.channelId} type="button" className={active === v.channelId ? 'on' : ''} onClick={() => setActive(v.channelId)}>
                    <Net k={c.network} s={18} lt />
                    {NET[c.network].n}
                    {v.text.trim() ? <i /> : null}
                  </button>
                );
              })}
            </div>
            {active === 'main' || !activeVar ? (
              <textarea className={sx('sa-ta', typing && 'typing')} value={text} placeholder={k('textPlaceholder')} onChange={(e) => setText(e.target.value)} disabled={locked} />
            ) : (
              <>
                <textarea
                  className="sa-ta"
                  value={activeVar.text}
                  placeholder={k('variantPlaceholder', { network: activeCh ? NET[activeCh.network].n : '' })}
                  onChange={(e) => setVar(activeVar.channelId, { text: e.target.value })}
                  disabled={locked}
                />
                {!activeVar.text.trim() ? <p className="sa-hint" style={{ margin: '8px 0 0' }}>{k('usesMain')}</p> : null}
              </>
            )}
            {!locked && langChans.length ? (
              <div className="sa-xrow" style={{ marginTop: 8 }}>
                <button type="button" className="sa-pill sm" disabled={!!busy || !text.trim()} onClick={() => void translate()}>
                  <Ic n="spark" s={14} />
                  {busy === 'translate' ? k('translating') : k('translate', { langs: [...new Set(langChans.map((c) => String(c.rules.lang).toUpperCase()))].join(', ') })}
                </button>
                <span className="sa-hint">{k('translateHint')}</span>
              </div>
            ) : null}
            <div className="sa-cnt">
              <span className={over ? 'over' : ''}>
                {curText.length}
                {limit ? ` / ${limit.toLocaleString(locale)}` : ''}
              </span>
              <span className={activeCh?.network === 'instagram' && hashCount > 30 ? 'over' : ''}>{a('ed.hashtags', { count: hashCount })}</span>
            </div>
          </div>

          {/* медиа */}
          <div className="sa-sec" style={{ ['--i' as any]: 3 }}>
            <div className="sa-sec-h">
              {isReel ? k('mediaVideo') : k('media')} <span>{isReel ? k('reelSub') : approver ? a('ed.mediaSub') : `${media.length} / 10`}</span>
            </div>
            <div className="sa-media">
              {media.map((m, i) => (
                <div
                  key={m.url}
                  className={sx('sa-th', m.approved === true && 'ok', m.approved === false && 'rej', brandOn && !isReel && m.kind === 'image' && selIdx === i && 'sel')}
                  style={{ ['--i' as any]: i }}
                  title={m.note || undefined}
                  onClick={() => m.kind === 'image' && setSelIdx(i)}
                >
                  <Thumb media={m} />
                  {m.brand ? <span className="sa-th-brand">{k('brandBadge')}</span> : null}
                  {m.kind === 'video' ? <span className="sa-th-kind">{k('video')}{m.size ? ` · ${Math.round(m.size / 1048576)} ${k('mb')}` : ''}</span> : null}
                  {!locked ? (
                    <span className="bt" onClick={(e) => e.stopPropagation()}>
                      {approver || !post ? (
                        <>
                          <button type="button" title={k('approveImage')} className={m.approved === true ? 'on' : ''} onClick={() => void reviewImage(i, true)}>
                            <Ic n="check" s={13} w={2.4} />
                          </button>
                          <button type="button" title={k('rejectImage')} className={m.approved === false ? 'on' : ''} onClick={() => void reviewImage(i, false)}>
                            <Ic n="x" s={13} w={2.4} />
                          </button>
                        </>
                      ) : null}
                      <button type="button" title={k('removeImage')} onClick={() => setMedia((x) => x.filter((_, j) => j !== i))}>
                        <Ic n="trash" s={13} w={2} />
                      </button>
                    </span>
                  ) : null}
                </div>
              ))}
              {busy === 'image' ? <div className="sa-th gen"><Thumb seed="gen" /></div> : null}
              {!locked && (isReel ? !media.some((m) => m.kind === 'video') : media.length < 10) ? (
                <button type="button" className="sa-th add" disabled={!!busy} onClick={() => fileRef.current?.click()}>
                  <Ic n={isReel ? 'video' : 'img'} s={22} />
                  {busy === 'upload' ? (uploadPct !== null ? `${uploadPct}%` : k('uploading')) : isReel ? k('addVideo') : a('ed.add')}
                </button>
              ) : null}
              {!locked && (isReel ? !media.some((m) => m.kind === 'video') : media.length < 10) ? (
                <button type="button" className="sa-th add" disabled={!!busy} title={k('lib.hint')} onClick={() => setLibOpen(true)}>
                  <Ic n="folder" s={22} />
                  {busy === 'library' ? k('lib.adding') : k('lib.button')}
                </button>
              ) : null}
            </div>
            <input
              ref={fileRef}
              type="file"
              hidden
              multiple={!isReel}
              accept={isReel ? 'video/mp4,video/quicktime' : 'image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm'}
              onChange={(e) => void upload(e.target.files)}
            />
            {isReel && media.length && !media.some((m) => m.kind === 'video') ? <p className="sa-hint sa-warn-t">{k('reelNeedsVideo')}</p> : null}
            {isStory ? <p className="sa-hint">{k('storyHint')}</p> : null}
            {isStory && media.length > 1 ? <p className="sa-hint sa-warn-t">{k('storyOneMedia')}</p> : null}
            {isStory && variants.some((v) => chById.get(v.channelId) && chById.get(v.channelId)!.network !== 'instagram') ? <p className="sa-hint sa-warn-t">{k('storyIgOnly')}</p> : null}
            {!locked && !isReel ? (
              <div className="sa-xrow">
                <input className="sa-in" value={imgPrompt} placeholder={k('imagePromptPlaceholder')} onChange={(e) => setImgPrompt(e.target.value)} />
                <button type="button" className="sa-pill sm" disabled={!!busy} onClick={() => void genImage()}>
                  <Ic n="spark" s={14} />
                  {busy === 'image' ? k('generating') : k('generateImage')}
                </button>
                {canva?.connected && canva.imageGeneration ? (
                  <button type="button" className="sa-pill sm" disabled={!!busy || !imgPrompt.trim() || media.length >= 10} title={k('canvaGenHint')} onClick={() => void genCanvaImage()}>
                    {busy === 'canvaGen' ? k('canvaGenerating') : k('canvaGenerate')}
                  </button>
                ) : null}
              </div>
            ) : null}
            {!locked && !isReel && brandOn ? (
              <BrandCardPanel
                media={media}
                selIdx={selIdx}
                title={title}
                story={isStory}
                busy={busy === 'brand' ? 'apply' : busy === 'brandRegen' ? 'regen' : null}
                onApply={(o) => void runBrand('overlay', o)}
                onRegen={(o) => void runBrand('regen', o)}
                onPreview={setBrandPv}
              />
            ) : null}
            {!locked && (canva?.connected || (!isReel && gamma?.connected)) ? (
              <button type="button" className="sa-lnk sa-more-src" aria-expanded={moreSrc} onClick={() => setMoreSrc((v) => !v)}>
                {moreSrc ? k('moreSrcHide') : k('moreSrc')}
              </button>
            ) : null}
            {moreSrc ? (
              <>
            {!locked && canva?.connected ? (
              <div className="sa-xrow">
                <span className="sa-net" style={{ width: 30, height: 30, fontWeight: 700, fontSize: 13 }}>
                  C
                </span>
                {post ? (
                  <>
                    <button type="button" className="sa-pill sm" disabled={!!busy || media.length >= 10} onClick={() => setCanvaPick('designs')}>
                      {k('canvaFrom')}
                    </button>
                    <select className="sa-sel" value={canvaPreset} onChange={(e) => setCanvaPreset(e.target.value as CanvaPreset)} aria-label={k('canvaSize')}>
                      {(['square', 'portrait', 'story', 'landscape'] as CanvaPreset[]).map((x) => (
                        <option key={x} value={x}>
                          {t(`crm.smm2.canva.preset.${x}`)}
                        </option>
                      ))}
                    </select>
                    <button type="button" className="sa-pill sm" disabled={!!busy} onClick={() => void openInCanva()}>
                      {busy === 'canva' ? k('canvaOpening') : k('canvaOpen')}
                    </button>
                    <button type="button" className="sa-lnk" disabled={!!busy || media.length >= 10} onClick={() => setCanvaPick('templates')}>
                      {k('canvaTemplate')}
                    </button>
                  </>
                ) : (
                  <span className="sa-hint">{k('canvaSaveFirst')}</span>
                )}
              </div>
            ) : null}
            {!locked && !isReel && gamma?.connected ? (
              <div className="sa-xrow">
                <span className="sa-net" style={{ width: 30, height: 30, fontWeight: 700, fontSize: 14 }} title="Gamma">
                  γ
                </span>
                {gammaJob?.status === 'pending' ? (
                  <span className="sa-hint">{k('gammaPending')}</span>
                ) : (
                  <>
                    <select className="sa-sel" value={gammaDims} onChange={(e) => setGammaDims(e.target.value as GammaDimensions)} aria-label={k('gammaSize')}>
                      {(['4x5', '1x1', '9x16'] as GammaDimensions[]).map((x) => (
                        <option key={x} value={x}>
                          {t(`crm.smm2.editor.gammaDim.${x}`)}
                        </option>
                      ))}
                    </select>
                    <select className="sa-sel" value={gammaCards} onChange={(e) => setGammaCards(Number(e.target.value))} aria-label={k('gammaCards')}>
                      {[1, 2, 3, 4, 5, 6, 7, 8, 10].map((n) => (
                        <option key={n} value={n}>
                          {k('gammaCardsN', { count: n })}
                        </option>
                      ))}
                    </select>
                    <select className="sa-sel" value={gammaImages} onChange={(e) => setGammaImages(e.target.value as GammaImages)} aria-label={k('gammaImages')}>
                      {(['ai', 'stock', 'none'] as GammaImages[]).map((x) => (
                        <option key={x} value={x}>
                          {t(`crm.smm2.editor.gammaImg.${x}`)}
                        </option>
                      ))}
                    </select>
                    <button type="button" className="sa-pill sm" disabled={!!busy || !text.trim() || media.length >= 10} onClick={() => void runGamma()}>
                      {busy === 'gamma' ? k('gammaStarting') : k('gammaMake')}
                    </button>
                  </>
                )}
                {gammaJob?.gammaUrl ? (
                  <a className="sa-lnk" href={gammaJob.gammaUrl} target="_blank" rel="noreferrer">
                    {k('gammaOpen')}
                  </a>
                ) : null}
              </div>
            ) : null}
              </>
            ) : null}
          </div>

          {libOpen ? (
            <MediaLibraryPicker
              accept={isReel ? 'video' : 'any'}
              max={isReel || isStory ? 1 : 10 - media.filter((x) => x.kind !== 'video').length}
              busy={busy === 'library'}
              onClose={() => setLibOpen(false)}
              onPick={(ids) => void pickFromLibrary(ids)}
            />
          ) : null}
          {canvaPick && post ? (
            <CanvaPicker
              mode={canvaPick}
              defaults={{ title, text }}
              busy={busy === 'canvaImport'}
              onClose={() => setCanvaPick(null)}
              onPickDesign={(id) => void canvaRun('canvaImport', (pid) => contentApi.canvaImport(pid, id), k('canvaImported')).then((r) => r && setCanvaPick(null))}
              onAutofill={(tid, fields) => void canvaRun('canvaImport', (pid) => contentApi.canvaAutofill(pid, tid, fields), k('canvaImported')).then((r) => r && setCanvaPick(null))}
            />
          ) : null}

          {/* история и комментарии */}
          {post ? (
            <div className="sa-sec" style={{ ['--i' as any]: 4 }}>
              <div className="sa-sec-h">{k('history')}</div>
              <div className="sa-cmts">
                {post.comments.length ? (
                  post.comments
                    .slice()
                    .reverse()
                    .map((c) => (
                      <div key={c.id} className="sa-cmt">
                        <div className="h">
                          <b>{c.by || '—'}</b>
                          <span>{fmtDateTime(c.at, locale)}</span>
                        </div>
                        <div>
                          {c.kind !== 'comment' ? <em>{t(`crm.smm2.commentKind.${c.kind}`, c.kind)}</em> : null} {c.text}
                        </div>
                      </div>
                    ))
                ) : (
                  <p className="sa-hint">{k('noComments')}</p>
                )}
              </div>
              <div className="sa-xrow">
                <input
                  className="sa-in"
                  value={comment}
                  placeholder={k('commentPlaceholder')}
                  onChange={(e) => setComment(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && comment.trim() && void run('comment', () => contentApi.comment(post.id, comment)).then(() => setComment(''))}
                />
                <button type="button" className="sa-pill sm" disabled={!comment.trim() || !!busy} onClick={() => void run('comment', () => contentApi.comment(post.id, comment)).then(() => setComment(''))}>
                  {k('send')}
                </button>
              </div>
            </div>
          ) : null}
        </div>

        <div className="sa-dside">
          {/* когда */}
          <div className="sa-sec" style={{ ['--i' as any]: 1 }}>
            <div className="sa-sec-h">{k('when')}</div>
            {variants.length > 1 && !locked ? (
              <div className="sa-when-i all">
                <span className="sa-net lt" style={{ width: 26, height: 26 }}>
                  <Ic n="clock" s={14} />
                </span>
                <b>{k('allChannels')}</b>
                <WhenInput value={variants[0]?.publishAt || ''} onChange={setAllTimes} />
              </div>
            ) : null}
            <div className="sa-when">
              {variants.map((v) => {
                const c = chById.get(v.channelId);
                const pvv = post?.variants.find((x) => x.channelId === v.channelId);
                if (!c) return null;
                return (
                  <div key={v.channelId} className="sa-when-w">
                    <div className="sa-when-i">
                      <Net k={c.network} s={26} />
                      <b>{c.accountName}</b>
                      <WhenInput value={v.publishAt} disabled={locked || pvv?.status === 'published'} onChange={(x) => setVar(v.channelId, { publishAt: x })} />
                    </div>
                    <div className="sa-when-m">
                      {pvv ? <Status tone={VTONE[pvv.status] || ''} label={t(`crm.smm2.vstatus.${pvv.status}`)} /> : null}
                      <span>{t(`crm.smm2.autonomy.${c.autonomy}`)}</span>
                      {pvv?.url ? (
                        <a className="sa-lnk" href={pvv.url} target="_blank" rel="noreferrer">
                          <Ic n="ext" s={12} /> {k('openPost')}
                        </a>
                      ) : null}
                    </div>
                    {pvv?.error ? (
                      <div className="sa-err-t">
                        {pvv.error === 'removed_in_network' ? k('removedInNetwork') : pvv.error}
                        {pvv.status === 'scheduled' ? <span className="sa-hint"> · {k('willRetry')}</span> : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
            {!variants.length ? <p className="sa-hint">{k('pickChannels')}</p> : null}
            {best && pvCh ? (
              <p className="sa-hint" style={{ margin: '10px 0 0' }}>
                <Ic n="spark" s={12} /> {a('ed.bestTime', { net: NET[pvCh.network].n, when: `${DOW[best.dow]}, ${String(best.hour).padStart(2, '0')}:00` })}
              </p>
            ) : null}
          </div>

          {/* параметры */}
          <div className="sa-sec" style={{ ['--i' as any]: 2 }}>
            <div className="sa-sec-h">{k('settings')}</div>
            <div className="sa-fields">
              <label>
                <span>{k('format')}</span>
                <select className="sa-sel" value={format} disabled={locked} onChange={(e) => setFormat(e.target.value as PostFormat)}>
                  {(['post', 'carousel', 'reel', 'story'] as PostFormat[]).map((f) => (
                    <option key={f} value={f}>
                      {t(`crm.smm2.format.${f}`)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>{k('rubric')}</span>
                <input className="sa-in" value={rubric} disabled={locked} placeholder={k('rubricPlaceholder')} list="sa-rubrics" onChange={(e) => setRubric(e.target.value)} />
                <datalist id="sa-rubrics">
                  {rubricNames.map((r) => (
                    <option key={r} value={r} />
                  ))}
                </datalist>
              </label>
              <label>
                <span>{k('plan')}</span>
                <select className="sa-sel" value={planId || ''} disabled={locked} onChange={(e) => setPlanId(e.target.value || null)}>
                  <option value="">{k('noPlan')}</option>
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          {/* превью */}
          <div className="sa-sec" style={{ ['--i' as any]: 3 }}>
            <div className="sa-sec-h">{k('preview')}</div>
            {variants.length > 1 ? (
              <div className="sa-pvnet">
                {variants.map((v) => {
                  const c = chById.get(v.channelId);
                  return c ? (
                    <button key={v.channelId} type="button" className={pvId === v.channelId ? 'on' : ''} onClick={() => setPv(v.channelId)} title={c.accountName}>
                      <Net k={c.network} s={30} />
                    </button>
                  ) : null;
                })}
              </div>
            ) : null}
            <Phone net={pvCh?.network || 'instagram'} name={pvCh?.accountName || ''} text={pvText} media={phoneMedia} placeholder={a('textPh')} seed={post?.id} format={format} />
          </div>
        </div>
      </div>

      <div className="sa-dft">
        {post && !locked ? (
          <button
            type="button"
            className="sa-pill sm danger"
            disabled={!!busy}
            onClick={async () => {
              if (!(await showConfirm(k('deleteConfirm'), { title: k('delete'), confirmLabel: k('delete'), cancelLabel: k('cancel'), danger: true }))) return;
              await run('delete', async () => {
                await contentApi.remove(post.id);
                return null;
              });
              onClose();
            }}
          >
            <Ic n="trash" s={14} />
            {k('delete')}
          </button>
        ) : null}
        {post && onOpenPost ? (
          <button
            type="button"
            className="sa-lnk"
            disabled={!!busy}
            title={k('duplicateHint')}
            onClick={async () => {
              const copy = await run('duplicate', () => contentApi.duplicate(post.id), k('duplicated'));
              if (copy) onOpenPost(copy.id);
            }}
          >
            <Ic n="copy" s={14} />
            {k('duplicate')}
          </button>
        ) : null}
        {post && onOpenPost && post.abLabel !== 'B' ? (
          <button
            type="button"
            className="sa-lnk"
            disabled={!!busy}
            title={k('abHint')}
            onClick={async () => {
              const b = await run('ab', () => contentApi.abVariant(post.id), k('abCreated'));
              if (b) onOpenPost(b.id);
            }}
          >
            {post.abGroup ? k('abOpenB') : k('abCreate')}
          </button>
        ) : null}
        <span className="sp" />
        {approver && post && ['review', 'changes'].includes(status) ? (
          <div className="sa-ftnote">
            <input className="sa-in" value={note} placeholder={k('notePlaceholder')} onChange={(e) => setNote(e.target.value)} />
            <button type="button" className="sa-pill sm" disabled={!note.trim() || !!busy} onClick={() => void run('changes', () => contentApi.changes(post.id, note), k('sentBack')).then(() => setNote(''))}>
              {k('requestChanges')}
            </button>
          </div>
        ) : null}
        {!locked && !(approver && post && ['approved', 'scheduled', 'partial', 'failed'].includes(status)) ? (
          <button type="button" className="sa-pill sm" disabled={!!busy} onClick={() => void save()}>
            {busy === 'save' ? k('saving') : k('saveDraft')}
          </button>
        ) : null}
        {!locked && (!post || ['draft', 'changes', 'rejected'].includes(status)) && !approver ? (
          <button type="button" className="sa-pill sm dark" disabled={!!busy || !variants.length || over} onClick={() => void saveThen((id) => contentApi.submit(id), 'submit', k('submitted'))}>
            {k('submit')}
          </button>
        ) : null}
        {!locked && approver && !['approved', 'scheduled', 'published', 'partial', 'failed'].includes(status) ? (
          <button type="button" className="sa-pill sm dark" disabled={!!busy || !variants.length || over} onClick={() => void saveThen((id) => contentApi.approve(id), 'approve', k('approved'))}>
            <Ic n="clock" s={14} />
            {variants.some((v) => v.publishAt) ? a('ed.schedule') : k('approve')}
          </button>
        ) : null}
        {approver && post && ['approved', 'scheduled', 'partial', 'failed'].includes(status) ? (
          <>
            {!locked ? (
              <button type="button" className="sa-pill sm" disabled={!!busy || over} onClick={() => void save()}>
                {k('saveSchedule')}
              </button>
            ) : null}
            <button type="button" className="sa-pill sm dark" disabled={!!busy} onClick={() => void run('publish', () => contentApi.publishNow(post.id)).then((r) => r && toast(r.status === 'published' ? k('alreadyPublished') : k('publishing')))}>
              {status === 'failed' || status === 'partial' ? <Ic n="refresh" s={14} /> : <Ic n="send" s={14} />}
              {status === 'failed' || status === 'partial' ? a('ed.retry') : k('publishNow')}
            </button>
          </>
        ) : null}
      </div>
    </div>,
  );
}

/**
 * «Когда»: общий DateInput + TimeInput (как везде в CRM) вместо нативного datetime-local.
 * Значение — локальное «YYYY-MM-DDTHH:MM» ('' = без даты); без времени ставим 10:00.
 */
function WhenInput({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const [d, tm] = value ? value.split('T') : ['', ''];
  return (
    <span className="sa-dt">
      <DateInput value={d} disabled={disabled} className="sa-in" onChange={(nd) => onChange(nd ? `${nd}T${tm || '10:00'}` : '')} />
      <TimeInput value={tm} disabled={disabled || !d} className="sa-in" onChange={(nt) => d && onChange(nt ? `${d}T${nt}` : `${d}T10:00`)} />
    </span>
  );
}

/** Превью для внешних мест (старый API): как в ленте. */
export function PostPreview({ network, name, text, media }: { network: string; name: string; text: string; media: MediaItem[] }) {
  return <Phone net={(network as any) || 'instagram'} name={name} text={text} media={media} placeholder="" />;
}
