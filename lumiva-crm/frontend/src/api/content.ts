import { api, API_BASE } from './client';

/** Контент и публикации (/marketing/smm) — единый движок, см. md/content_engine_plan.md. */
export type Network = 'instagram' | 'facebook' | 'telegram' | 'linkedin' | 'vk' | 'threads' | 'youtube' | 'tiktok';
export type Autonomy = 'suggest' | 'assisted' | 'auto';
export type PostFormat = 'post' | 'carousel' | 'story' | 'reel' | 'article';
export type PostStatus = 'draft' | 'review' | 'changes' | 'approved' | 'scheduled' | 'published' | 'partial' | 'failed' | 'rejected';
export type VariantStatus = 'pending' | 'scheduled' | 'publishing' | 'published' | 'failed' | 'skipped';

export type Caps = { maxText: number; maxImages: number; requiresMedia: boolean; formats: PostFormat[]; ready: boolean; video?: boolean; maxVideoMb?: number; videoOnly?: boolean };

export type ContentChannel = {
  id: string;
  network: Network;
  accountId: string;
  accountName: string;
  accountHandle: string | null;
  avatarUrl: string | null;
  autonomy: Autonomy;
  rules: { dailyLimit?: number; timezone?: string | null; hashtags?: string; signature?: string; pageId?: string; kind?: string; utm?: boolean; lang?: 'ru' | 'en' | 'tr' | 'de' | null };
  enabled: boolean;
  status: 'ok' | 'error' | string;
  lastError: string | null;
  departmentIds: string[];
  caps: Caps | null;
};

/** brand — картинка собрана бренд-накладкой (SMM → Бренд-кит); src — исходный фон. */
/** Кадр фото под накладкой: заполнить со сдвигом (fx/fy 0…1) или целиком на размытом фоне; текст сверху/снизу. */
export type BrandFrame = { fit?: 'cover' | 'contain'; fx?: number; fy?: number; pos?: 'top' | 'bottom' };
export type BrandOverlay = { layout: string; headline: string; kicker?: string; badge?: string; sub?: string; story?: boolean; figure?: string; src?: string } & BrandFrame;
/** Файл взят из «Медиа» (в посте — копия). */
export type MediaOrigin = { mediaFileId: string; name?: string; folderId?: string; folderName?: string; hotelId?: string | null; hotelName?: string | null };
export type MediaItem = { url: string; kind: 'image' | 'video'; approved?: boolean | null; note?: string; size?: number; brand?: BrandOverlay; w?: number; h?: number; origin?: MediaOrigin };

export type BrandLayout = 'photo' | 'dark' | 'light' | 'accent';
/** накладка на картинку поста: макеты кита + «только лого» */
export type OverlayLayout = BrandLayout | 'logo';
export type BrandColors = { ink: string; paper: string; accent: string; accent2: string };
export type BrandKit = {
  enabled: boolean;
  layout: BrandLayout | 'auto';
  kicker: string;
  kickerDefault: string;
  logoUrl: string | null;
  logo: { url: string; from: 'kit' | 'brain' | 'company' } | null;
  headingFont: string;
  textFont: string;
  fontFile: { name: string } | null;
  colors: Partial<BrandColors>;
  effective: { colors: BrandColors; headingFont: string; textFont: string };
  fromGuide: { colors: Partial<BrandColors>; fonts: { heading?: string; text?: string } };
};

export type ContentVariant = {
  id: string;
  channelId: string;
  text: string | null;
  publishAt: string | null;
  status: VariantStatus;
  externalId: string | null;
  url: string | null;
  error: string | null;
  attempts: number;
  publishedAt: string | null;
  metrics: Record<string, number> | null;
};

export type PostComment = { id: string; kind: string; text: string | null; by: string | null; at: string };

export type ContentPost = {
  id: string;
  /** A/B-тест: общий id пары и метка варианта */
  abGroup?: string | null;
  abLabel?: 'A' | 'B' | null;
  planId: string | null;
  title: string;
  rubric: string | null;
  format: PostFormat;
  text: string;
  media: MediaItem[];
  status: PostStatus;
  textApproved: boolean | null;
  /** цены/акции: ждёт одобрения владельца (куратор-автопилот такие посты не одобряет) */
  ownerHold?: boolean;
  source: 'manual' | 'ai_office' | 'ai_employee';
  departmentId: string | null;
  agentId: string | null;
  comments: PostComment[];
  reviewNote: string | null;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  variants: ContentVariant[];
};

export type ContentPlan = { id: string; title: string; periodFrom: string | null; periodTo: string | null; status: 'draft' | 'review' | 'approved'; source: string; departmentId: string | null; approvedAt: string | null; createdAt: string; posts: number; shareToken?: string | null; approvedPosts?: number };

export type VideoAccount = { id: string; accountId: string; name: string | null; avatarUrl: string | null; username: string | null; added: boolean };

export type ConnectOptions = {
  meta: { connected: boolean; error: string | null; pages: Array<{ pageId: string; name: string; picture: string | null; instagram: { id: string; username: string | null; added: boolean } | null; facebookAdded: boolean }> };
  youtube: { configured: boolean; connections: VideoAccount[] };
  tiktok: { configured: boolean; connections: VideoAccount[] };
  threads: { configured: boolean; planLocked?: boolean; connections: Array<{ id: string; userId: string; name: string | null; avatarUrl: string | null; expiresAt: string | null; added: boolean }> };
  vk: { configured: boolean; connections: Array<{ id: string; name: string | null; avatarUrl: string | null; groups: Array<{ id: string; name: string; screenName: string | null; photo: string | null; added: boolean }> }> };
  telegram: { bots: Array<{ id: string; username: string | null }> };
  linkedin: { configured: boolean; orgEnabled: boolean; connections: Array<{ id: string; name: string | null; avatarUrl: string | null; expiresAt: string | null; targets: Array<{ urn: string; name: string; kind: 'person' | 'organization'; added: boolean }> }> };
};

/** Gamma: дизайн поста из текста (ключ API клиента, SMM → Каналы). */
export type GammaDimensions = '4x5' | '1x1' | '9x16';
export type GammaImages = 'ai' | 'stock' | 'none';
export type GammaStatus = { connected: boolean; name: string | null; keyTail: string | null; themeId: string | null; themeName: string | null; dimensions: GammaDimensions };
export type GammaTheme = { id: string; name: string; type: string };
export type GammaJob = {
  id: string;
  postId: string;
  status: 'pending' | 'done' | 'failed';
  dimensions: GammaDimensions | null;
  cards: number | null;
  gammaUrl: string | null;
  images: number;
  credits: number | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
};
export type CanvaStatus = { configured: boolean; connected: boolean; planLocked?: boolean; name: string | null; connectionId: string | null; /** генерация картинок Canva (preview-API, только если Canva разрешила этому аккаунту) */ imageGeneration?: boolean };
export type CanvaDesign = { id: string; title: string | null; thumbnail: string | null; pages: number | null; updatedAt: string | null };
export type CanvaTemplate = { id: string; title: string | null; thumbnail: string | null };
export type CanvaPreset = 'square' | 'portrait' | 'story' | 'landscape';

export type Overview = {
  review: number;
  changes: number;
  drafts: number;
  ready: number;
  scheduled7: number;
  published7: number;
  failedCount: number;
  channels: { n: number; broken: number };
  upcoming: Array<{ id: string; publishAt: string; status: string; network: Network; channelName: string; postId: string; title: string; excerpt: string; thumb: string | null }>;
  failedList: Array<{ id: string; error: string | null; network: Network; channelName: string; postId: string; title: string }>;
};

export type Totals = { posts: number; measured: number; reach: number; likes: number; comments: number; shares: number; saved: number; leads?: number };
export type DailySeries = { dates: string[]; reach: number[]; er: Array<number | null>; followers: Array<number | null> };
export type Analytics = {
  days: number;
  totals: Totals;
  /** тот же срок до начала периода */
  prevTotals?: Totals;
  followers?: { now: number | null; delta: number | null; prevDelta: number | null };
  daily?: DailySeries & { prev: DailySeries; hasFollowers: boolean };
  /** ER (%) по слотам «пн..вс × 2 часа», null — постов не было */
  heat?: { measured: number; cells: Array<Array<number | null>> };
  byNetwork: Record<string, { posts: number; measured: number; reach: number; engagement: number }>;
  /** Лучшие слоты «день недели (1=пн) × час» по ER; только сети с ≥ 8 измеренными постами. */
  bestTimes: Record<string, Array<{ dow: number; hour: number; er: number; n: number }>>;
  abTests: AbTest[];
  /** заявки (лиды по UTM поста) по рубрикам */
  leadsByRubric?: Array<{ rubric: string; leads: number }>;
  top: Array<AnalyticsRow & { engagement: number }>;
  posts: AnalyticsRow[];
};
export type AbSide = { postId: string; title: string; excerpt: string; published: number; measured: number; reach: number; engagement: number; er: number | null };
export type AbTest = { group: string; A: AbSide; B: AbSide; winner: 'A' | 'B' | null };
export type AnalyticsRow = { id: string; postId: string; url: string | null; publishedAt: string; metrics: Record<string, number> | null; leads?: number; network: Network; channelName: string; title: string; rubric: string | null; excerpt: string; thumb: string | null };

export type ChannelStats = { followers: number | null; delta30: number | null; series: Array<number | null>; posts30: number; measured30: number; reach30: number; engagement30: number; er30: number | null };
export type ActivityEvent = {
  kind: string;
  at: string;
  who: string | null;
  note: string | null;
  postId: string | null;
  title: string | null;
  excerpt: string | null;
  thumb: string | null;
  network: Network | null;
  channelName: string | null;
  source: string | null;
};

export type SavePostBody = {
  title?: string;
  rubric?: string | null;
  format?: PostFormat;
  text?: string;
  media?: MediaItem[];
  planId?: string | null;
  variants?: Array<{ channelId: string; text?: string | null; publishAt?: string | null }>;
};

export type RubricTarget = { name: string; share: number };
export type ContentComment = {
  id: string; network: Network; author: string | null; text: string; commentedAt: string | null; sentiment: 'pos' | 'neu' | 'neg' | null; aiReply: string | null;
  replyText: string | null; repliedAt: string | null; repliedBy: string | null; status: 'new' | 'replied' | 'done'; error: string | null;
  postId: string | null; postTitle: string | null; thumb: string | null; channelName: string | null; postUrl: string | null; isReply: boolean;
};
export type CommentsList = { items: ContentComment[]; counts: { new: number; neg: number }; error: string | null; checkedAt: string | null };
export type SharedPlan = {
  company: { name: string; logoUrl: string | null; lang: string };
  plan: { title: string; periodFrom: string | null; periodTo: string | null; status: string };
  posts: Array<{ id: string; title: string; rubric: string | null; format: PostFormat; text: string; media: Array<{ url: string; kind: 'image' | 'video' }>; status: PostStatus; reviewNote: string | null;
    clientNotes: Array<{ kind: string; text: string | null; by: string; at: string }>; variants: Array<{ network: Network; account: string; at: string | null; text: string | null }> }>;
};
/** Публичная страница согласования плана (/cp/:token) — без входа. */
export async function sharedPlanApi(token: string, path = '', body?: unknown): Promise<SharedPlan> {
  const res = await fetch(`${API_BASE}/public/content/plan/${encodeURIComponent(token)}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* html */
  }
  if (!res.ok) throw new Error(data?.message || `HTTP ${res.status}`);
  return data as SharedPlan;
}
export type ContentSettings = {
  rubrics: RubricTarget[];
  events: { lowOccupancy?: boolean; hotelPromos?: boolean; products?: boolean; priceDrops?: boolean; productSales?: boolean; holidays?: boolean; holidayKeys?: string[]; holidayLeadDays?: number; channelIds?: string[] };
};
export type RubricStatus = { days: number; total: number; other: number; items: Array<{ name: string; targetPct: number; actual: number; actualPct: number; need: number }> };
export type EvergreenItem = { postId: string; title: string; rubric: string | null; thumb: string | null; network: Network; publishedAt: string; reach: number; eng: number; er: number; vsMedian: number | null };

const B = '/content';
export const contentApi = {
  overview: () => api.get<Overview>(`${B}/overview`),
  analytics: (days: number) => {
    let tz = 'UTC';
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      /* старый браузер — UTC */
    }
    return api.get<Analytics>(`${B}/analytics?days=${days}&tz=${encodeURIComponent(tz)}`);
  },
  channels: () => api.get<ContentChannel[]>(`${B}/channels`),
  options: () => api.get<ConnectOptions>(`${B}/channels/options`),
  channelStats: () => api.get<Record<string, ChannelStats>>(`${B}/channels/stats`),
  activity: (limit = 30) => api.get<ActivityEvent[]>(`${B}/activity?limit=${limit}`),
  addChannel: (body: Record<string, unknown>) => api.post<ContentChannel>(`${B}/channels`, body),
  updateChannel: (id: string, body: Partial<Pick<ContentChannel, 'autonomy' | 'enabled' | 'rules' | 'departmentIds'>>) => api.patch<ContentChannel>(`${B}/channels/${id}`, body),
  removeChannel: (id: string) => api.delete<{ ok: boolean }>(`${B}/channels/${id}`),
  linkedinAuthUrl: () => api.get<{ url: string }>(`${B}/linkedin/auth-url`),
  vkAuthUrl: () => api.get<{ url: string }>(`${B}/vk/auth-url`),
  threadsAuthUrl: () => api.get<{ url: string }>(`${B}/threads/auth-url`),
  youtubeAuthUrl: () => api.get<{ url: string }>(`${B}/youtube/auth-url`),
  tiktokAuthUrl: () => api.get<{ url: string }>(`${B}/tiktok/auth-url`),
  /** Видео — частями по 8 МБ (nginx пропускает ≤ 32 МБ за запрос); onProgress 0..1 */
  uploadVideo: async (file: File, onProgress?: (p: number) => void): Promise<MediaItem> => {
    const st = await api.post<{ uploadId: string; chunkSize: number }>(`${B}/media/video/start`, { name: file.name, size: file.size });
    let i = 0;
    for (let off = 0; off < file.size; off += st.chunkSize, i++) {
      const f = new FormData();
      f.append('chunk', file.slice(off, Math.min(off + st.chunkSize, file.size)), 'chunk');
      await api.postForm(`${B}/media/video/${st.uploadId}/chunk?index=${i}`, f);
      onProgress?.(Math.min(1, (off + st.chunkSize) / file.size));
    }
    return api.post<MediaItem>(`${B}/media/video/${st.uploadId}/finish`, {});
  },
  sharePlan: (id: string) => api.post<{ token: string }>(`${B}/plans/${id}/share`, {}),
  unsharePlan: (id: string) => api.del<{ ok: true }>(`${B}/plans/${id}/share`),
  holidays: (lang: string) => api.get<{ items: Array<{ key: string; market: string; name: string; date: string | null }>; defaults: string[] }>(`${B}/holidays`, { params: { lang } }),
  runEvents: () => api.post<{ created: number; planId: string | null; kinds: Record<string, number> }>(`${B}/events/run`, {}),
  comments: (filter: 'new' | 'neg' | 'all') => api.get<CommentsList>(`${B}/comments`, { params: { filter } }),
  syncComments: () => api.post<{ added: number; errors: string[] }>(`${B}/comments/sync`, {}),
  replyComment: (id: string, text: string) => api.post<{ ok: true }>(`${B}/comments/${id}/reply`, { text }),
  commentStatus: (id: string, status: 'new' | 'done') => api.patch<{ ok: true }>(`${B}/comments/${id}`, { status }),
  translatePost: (id: string, overwrite = false) => api.post<{ post: ContentPost; translated: number }>(`${B}/posts/${id}/translate`, { overwrite }),
  settings: () => api.get<ContentSettings>(`${B}/settings`),
  saveSettings: (body: Partial<ContentSettings>) => api.put<ContentSettings>(`${B}/settings`, body),
  rubricStatus: (days = 14) => api.get<RubricStatus>(`${B}/rubrics/status`, { params: { days } }),
  evergreen: () => api.get<EvergreenItem[]>(`${B}/evergreen`),
  recycle: (id: string) => api.post<ContentPost>(`${B}/posts/${id}/recycle`, {}),
  /** Фото/видео из «Медиа» → копии для поста */
  fromLibrary: (fileIds: string[]) => api.post<{ items: MediaItem[]; skipped: string[] }>(`${B}/media/from-library`, { fileIds }),
  uploadMedia: (file: File) => {
    const f = new FormData();
    f.append('file', file);
    return api.postForm<{ url: string; path: string }>(`${B}/media`, f);
  },
  brandKit: () => api.get<BrandKit>(`${B}/brand-kit`),
  brandKitSave: (body: Partial<{ enabled: boolean; layout: string; kicker: string; headingFont: string; textFont: string; colors: Partial<BrandColors>; logoUrl: null; fontFile: null }>) => api.put<BrandKit>(`${B}/brand-kit`, body),
  brandKitLogo: (file: File) => {
    const f = new FormData();
    f.append('file', file);
    return api.postForm<BrandKit>(`${B}/brand-kit/logo`, f);
  },
  brandKitFont: (file: File) => {
    const f = new FormData();
    f.append('file', file);
    return api.postForm<BrandKit>(`${B}/brand-kit/font`, f);
  },
  brandKitPreview: (body: { layout: OverlayLayout; headline?: string; kicker?: string; badge?: string; sub?: string; figure?: string; story?: boolean; src?: string } & BrandFrame) => api.post<{ dataUrl: string }>(`${B}/brand-kit/preview`, body),
  postBrand: (postId: string, body: { index?: number; layout?: string; headline?: string; kicker?: string; badge?: string; figure?: string; sub?: string } & BrandFrame) => api.post<ContentPost>(`${B}/posts/${postId}/brand`, body),
  postBrandRegenerate: (postId: string, body: { index?: number; prompt?: string; layout?: string; headline?: string; kicker?: string; badge?: string; figure?: string; sub?: string }) =>
    api.post<ContentPost>(`${B}/posts/${postId}/brand/regenerate`, body),
  compose: (body: { brief: string; channelIds: string[]; format?: PostFormat; withImage?: boolean; imagePrompt?: string; lang?: string }) =>
    api.post<{ title: string; text: string; variants: Record<string, string>; media: MediaItem[]; imagePrompt: string; imageError: string | null }>(`${B}/ai/compose`, body),
  image: (prompt: string, size?: string) => api.post<MediaItem & { error?: string }>(`${B}/ai/image`, { prompt, size }),
  posts: (q: { status?: string; from?: string; to?: string; channelId?: string; planId?: string } = {}) => {
    const p = new URLSearchParams(Object.entries(q).filter(([, v]) => v) as [string, string][]).toString();
    return api.get<ContentPost[]>(`${B}/posts${p ? `?${p}` : ''}`);
  },
  post: (id: string) => api.get<ContentPost>(`${B}/posts/${id}`),
  create: (body: SavePostBody) => api.post<ContentPost>(`${B}/posts`, body),
  update: (id: string, body: SavePostBody) => api.put<ContentPost>(`${B}/posts/${id}`, body),
  remove: (id: string) => api.delete<{ ok: boolean }>(`${B}/posts/${id}`),
  submit: (id: string) => api.post<ContentPost>(`${B}/posts/${id}/submit`, {}),
  approve: (id: string) => api.post<ContentPost>(`${B}/posts/${id}/approve`, {}),
  changes: (id: string, note: string, reject = false) => api.post<ContentPost>(`${B}/posts/${id}/changes`, { note, reject }),
  mediaReview: (id: string, index: number, approved: boolean, note?: string) => api.post<ContentPost>(`${B}/posts/${id}/media-review`, { index, approved, note }),
  comment: (id: string, text: string) => api.post<ContentPost>(`${B}/posts/${id}/comments`, { text }),
  publishNow: (id: string) => api.post<ContentPost>(`${B}/posts/${id}/publish-now`, {}),
  duplicate: (id: string) => api.post<ContentPost>(`${B}/posts/${id}/duplicate`, {}),
  abVariant: (id: string) => api.post<ContentPost>(`${B}/posts/${id}/ab`, {}),
  canvaStatus: () => api.get<CanvaStatus>(`${B}/canva/status`),
  gammaStatus: () => api.get<GammaStatus>(`${B}/gamma/status`),
  gammaConnect: (apiKey: string, name?: string) => api.post<GammaStatus>(`${B}/gamma/connection`, { apiKey, name }),
  gammaDisconnect: () => api.delete<GammaStatus>(`${B}/gamma/connection`),
  gammaThemes: (query?: string) => api.get<GammaTheme[]>(`${B}/gamma/themes${query ? `?query=${encodeURIComponent(query)}` : ''}`),
  gammaSettings: (body: { themeId?: string | null; themeName?: string | null; dimensions?: GammaDimensions }) => api.patch<GammaStatus>(`${B}/gamma/settings`, body),
  gammaGenerate: (postId: string, body: { dimensions?: GammaDimensions; cards?: number; images?: GammaImages }) => api.post<GammaJob>(`${B}/posts/${postId}/gamma`, body),
  gammaJob: (postId: string) => api.get<GammaJob>(`${B}/posts/${postId}/gamma`),
  canvaAuthUrl: () => api.get<{ url: string }>(`${B}/canva/auth-url`),
  canvaDisconnect: () => api.delete<{ ok: boolean }>(`${B}/canva/connection`),
  canvaDesigns: (query?: string, continuation?: string) =>
    api.get<{ items: CanvaDesign[]; continuation: string | null }>(`${B}/canva/designs?${new URLSearchParams({ ...(query ? { query } : {}), ...(continuation ? { continuation } : {}) }).toString()}`),
  canvaTemplates: (query?: string) => api.get<CanvaTemplate[]>(`${B}/canva/templates${query ? `?query=${encodeURIComponent(query)}` : ''}`),
  canvaTemplateFields: (id: string) => api.get<Array<{ name: string; type: string }>>(`${B}/canva/templates/${encodeURIComponent(id)}/fields`),
  canvaImport: (postId: string, designId: string) => api.post<ContentPost>(`${B}/posts/${postId}/canva/import`, { designId }),
  canvaOpen: (postId: string, preset: CanvaPreset) => api.post<{ designId: string; editUrl: string }>(`${B}/posts/${postId}/canva/open`, { preset }),
  canvaGenerateImage: (postId: string, prompt: string, aspect: string) => api.post<ContentPost>(`${B}/posts/${postId}/canva/generate-image`, { prompt, aspect }),
  canvaAutofill: (postId: string, templateId: string, fields: Record<string, string>) => api.post<ContentPost>(`${B}/posts/${postId}/canva/autofill`, { templateId, fields }),
  plans: () => api.get<ContentPlan[]>(`${B}/plans`),
  createPlan: (body: { title: string; periodFrom?: string; periodTo?: string }) => api.post<ContentPlan>(`${B}/plans`, body),
  approvePlan: (id: string) => api.post<ContentPlan>(`${B}/plans/${id}/approve`, {}),
  removePlan: (id: string) => api.delete<{ ok: boolean }>(`${B}/plans/${id}`),
};
