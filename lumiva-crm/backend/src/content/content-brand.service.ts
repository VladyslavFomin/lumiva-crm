import { BadRequestException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import axios from 'axios';
import { existsSync } from 'fs';
import { mkdir, readFile, stat, writeFile } from 'fs/promises';
import { dirname, extname } from 'path';
import { randomUUID } from 'crypto';
import { createCanvas, GlobalFonts, loadImage, type Image, type SKRSContext2D } from '@napi-rs/canvas';
import { extractRelativePathFromPublicUrl, joinUploadsAbsolute } from '../common/uploads-root.util';
import { ContentService, pgRows, type AiBrandFields, type ContentActor } from './content.service';
import type { BrandOverlay, MediaItem } from './content-adapters';

/**
 * Бренд-накладка (SMM → Бренд-кит): сервер сам собирает картинку поста в фирменном стиле —
 * рубрика + заголовок фирменным шрифтом + логотип компании, поверх картинки ИИ («photo»)
 * или типографической карточкой без фона («dark» / «light» / «accent»).
 *
 * Генераторы картинок (DALL-E, Canva AI) не умеют ни шрифты, ни логотип, поэтому это делается здесь.
 * Значения по умолчанию берутся сами: логотип — из настроек компании или картинки «logo» в «Мозге»,
 * цвета и шрифты — из бренд-гайда в «Мозге» (ContentService.brandProfile). Всё можно переопределить в ките.
 */

export const BRAND_LAYOUTS = ['photo', 'dark', 'light', 'accent'] as const;
export type BrandLayout = (typeof BRAND_LAYOUTS)[number];
type KitColors = { ink: string; paper: string; accent: string; accent2: string };

type KitRow = {
  tenantId: string;
  enabled: boolean;
  layout: string;
  logoUrl: string | null;
  headingFont: string | null;
  textFont: string | null;
  fontFile: string | null;
  colors: Partial<KitColors> | null;
  kicker: string | null;
};

const W = 1080;
const H = 1350;
const P = 84;
const DEFAULT_COLORS: KitColors = { ink: '#111113', paper: '#F6F7FB', accent: '#C8F560', accent2: '#6E9FFF' };
const FALLBACK_FONT = 'Inter';
const FONT_RE = /^[\p{L}\d][\p{L}\d .'-]{1,60}$/u;
const hexOk = (v: unknown): v is string => /^#[0-9a-f]{6}$/i.test(String(v || ''));

@Injectable()
export class ContentBrandService implements OnModuleInit {
  private readonly log = new Logger(ContentBrandService.name);
  private fontState = new Map<string, Promise<boolean>>();
  private logoCache = new Map<string, { mtime: number; img: Image; dark: boolean; opaque: boolean; box: [number, number, number, number] }>();

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly content: ContentService,
  ) {}

  async onModuleInit(): Promise<void> {
    // таблица — миграция 1798600000000-ContentBrandKits
    this.content.registerBrand(this);
  }

  private async q<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
    return pgRows<T>(await this.db.query(sql, params));
  }

  // ───────────────────────── кит ─────────────────────────

  private async row(tenantId: string): Promise<KitRow | null> {
    const [r] = await this.q<KitRow>(`SELECT * FROM "content_brand_kits" WHERE "tenantId" = $1`, [tenantId]);
    return r ?? null;
  }

  async enabled(tenantId: string): Promise<boolean> {
    return !!(await this.row(tenantId).catch(() => null))?.enabled;
  }

  async defaultLayout(tenantId: string): Promise<string> {
    return (await this.row(tenantId).catch(() => null))?.layout || 'auto';
  }

  /** Откуда логотип: кит → картинка «logo/лого» в «Мозге» → логотип компании из настроек. */
  private async logoSource(tenantId: string, kit: KitRow | null): Promise<{ rel: string; from: 'kit' | 'brain' | 'company' } | null> {
    if (kit?.logoUrl) {
      const rel = extractRelativePathFromPublicUrl(kit.logoUrl);
      if (rel) return { rel, from: 'kit' };
    }
    const [b] = await this.q(
      `SELECT storage_path FROM ai_brain_files WHERE tenant_id = $1 AND type = 'img' AND storage_path IS NOT NULL AND agent_id IS NULL
         AND name ~* '(logo|лого|logotip|логотип)' ORDER BY updated_at DESC LIMIT 1`,
      [tenantId],
    ).catch(() => [] as any[]);
    if (b?.storage_path) return { rel: String(b.storage_path), from: 'brain' };
    const [t] = await this.q(`SELECT "logoUrl" FROM tenants WHERE id = $1`, [tenantId]).catch(() => [] as any[]);
    const rel = t?.logoUrl ? extractRelativePathFromPublicUrl(String(t.logoUrl)) : null;
    return rel ? { rel, from: 'company' } : null;
  }

  /** Итоговые настройки: что задано в ките, иначе — из бренд-гайда, иначе — нейтральные значения. */
  private async resolved(tenantId: string, kit: KitRow | null) {
    const prof = await this.content.brandProfile(tenantId).catch(() => ({ style: '', colors: {}, fonts: {} }) as any);
    const own = (kit?.colors || {}) as Partial<KitColors>;
    const colors = {} as KitColors;
    for (const k of Object.keys(DEFAULT_COLORS) as Array<keyof KitColors>) colors[k] = hexOk(own[k]) ? own[k]! : hexOk(prof.colors?.[k]) ? prof.colors[k] : DEFAULT_COLORS[k];
    const headingFont = kit?.headingFont || prof.fonts?.heading || FALLBACK_FONT;
    const textFont = kit?.textFont || prof.fonts?.text || headingFont;
    const logo = await this.logoSource(tenantId, kit);
    const [t] = await this.q(`SELECT name FROM tenants WHERE id = $1`, [tenantId]).catch(() => [] as any[]);
    return {
      colors,
      headingFont,
      textFont,
      fontFile: kit?.fontFile || null,
      logo,
      kicker: kit?.kicker || String(t?.name || '').toUpperCase().slice(0, 40),
      layout: (kit?.layout || 'auto') as BrandLayout | 'auto',
      fromGuide: { colors: prof.colors || {}, fonts: prof.fonts || {} },
    };
  }

  async getKit(tenantId: string) {
    const kit = await this.row(tenantId);
    const r = await this.resolved(tenantId, kit);
    return {
      enabled: !!kit?.enabled,
      layout: r.layout,
      kicker: kit?.kicker || '',
      kickerDefault: r.kicker,
      logoUrl: kit?.logoUrl || null,
      logo: r.logo ? { url: `/v1/uploads/${r.logo.rel}`, from: r.logo.from } : null,
      headingFont: kit?.headingFont || '',
      textFont: kit?.textFont || '',
      fontFile: kit?.fontFile ? { name: decodeURIComponent(kit.fontFile.split('/').pop() || '') } : null,
      colors: (kit?.colors || {}) as Partial<KitColors>,
      effective: { colors: r.colors, headingFont: r.headingFont, textFont: r.textFont },
      fromGuide: r.fromGuide,
    };
  }

  async saveKit(tenantId: string, body: Record<string, any>) {
    const cur = await this.row(tenantId);
    const next: KitRow = {
      tenantId,
      enabled: body.enabled !== undefined ? !!body.enabled : !!cur?.enabled,
      layout: body.layout !== undefined ? (['auto', ...BRAND_LAYOUTS].includes(String(body.layout)) ? String(body.layout) : 'auto') : cur?.layout || 'auto',
      logoUrl: cur?.logoUrl ?? null,
      headingFont: body.headingFont !== undefined ? this.fontName(body.headingFont) : cur?.headingFont ?? null,
      textFont: body.textFont !== undefined ? this.fontName(body.textFont) : cur?.textFont ?? null,
      fontFile: cur?.fontFile ?? null,
      colors: cur?.colors ?? {},
      kicker: body.kicker !== undefined ? String(body.kicker || '').trim().slice(0, 60) || null : cur?.kicker ?? null,
    };
    if (body.colors && typeof body.colors === 'object') {
      const c: Partial<KitColors> = {};
      for (const k of Object.keys(DEFAULT_COLORS) as Array<keyof KitColors>) if (hexOk(body.colors[k])) c[k] = String(body.colors[k]).toUpperCase();
      next.colors = c;
    }
    if (body.logoUrl === null) next.logoUrl = null;
    if (body.fontFile === null) next.fontFile = null;
    // шрифт по названию проверяем сразу — иначе ошибка всплыла бы только на картинке
    for (const f of [next.headingFont, next.textFont]) if (f && f !== cur?.headingFont && f !== cur?.textFont && !(await this.ensureGoogleFont(f))) throw new BadRequestException(`Шрифт «${f}» не найден в Google Fonts — проверьте название или загрузите файл шрифта`);
    await this.upsert(next);
    return this.getKit(tenantId);
  }

  private fontName(v: unknown): string | null {
    const s = String(v || '').trim();
    if (!s) return null;
    if (!FONT_RE.test(s)) throw new BadRequestException('Название шрифта: буквы, цифры, пробелы');
    return s;
  }

  private async upsert(k: KitRow) {
    await this.q(
      `INSERT INTO "content_brand_kits" ("tenantId","enabled","layout","logoUrl","headingFont","textFont","fontFile","colors","kicker","updatedAt")
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,now())
       ON CONFLICT ("tenantId") DO UPDATE SET "enabled"=$2,"layout"=$3,"logoUrl"=$4,"headingFont"=$5,"textFont"=$6,"fontFile"=$7,"colors"=$8::jsonb,"kicker"=$9,"updatedAt"=now()`,
      [k.tenantId, k.enabled, k.layout, k.logoUrl, k.headingFont, k.textFont, k.fontFile, JSON.stringify(k.colors || {}), k.kicker],
    );
  }

  async uploadLogo(tenantId: string, file: { buffer: Buffer; originalname: string }) {
    if (!file?.buffer?.length) throw new BadRequestException('Пустой файл');
    const ext = extname(file.originalname || '').toLowerCase();
    if (!['.png', '.webp', '.jpg', '.jpeg'].includes(ext)) throw new BadRequestException('Логотип: PNG (лучше с прозрачным фоном), WEBP или JPG');
    await loadImage(file.buffer).catch(() => {
      throw new BadRequestException('Не удалось прочитать картинку');
    });
    const saved = await this.content.saveImage(tenantId, file.buffer, ext);
    const cur = await this.row(tenantId);
    await this.upsert({ ...(cur || this.blank(tenantId)), logoUrl: saved.url });
    return this.getKit(tenantId);
  }

  async uploadFont(tenantId: string, file: { buffer: Buffer; originalname: string }) {
    if (!file?.buffer?.length) throw new BadRequestException('Пустой файл');
    const ext = extname(file.originalname || '').toLowerCase();
    if (!['.ttf', '.otf'].includes(ext)) throw new BadRequestException('Шрифт: файл .ttf или .otf');
    if (file.buffer.length > 6 * 1024 * 1024) throw new BadRequestException('Файл шрифта больше 6 МБ');
    const safe = (file.originalname || `font${ext}`).replace(/[^\w.-]+/g, '_').slice(-80);
    const rel = `content/${tenantId}/fonts/${randomUUID().slice(0, 8)}-${safe}`;
    const abs = joinUploadsAbsolute(rel);
    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, file.buffer);
    if (!GlobalFonts.registerFromPath(abs, this.customAlias(tenantId, rel))) throw new BadRequestException('Файл шрифта повреждён или не поддерживается');
    const cur = await this.row(tenantId);
    await this.upsert({ ...(cur || this.blank(tenantId)), fontFile: rel });
    return this.getKit(tenantId);
  }

  private blank(tenantId: string): KitRow {
    return { tenantId, enabled: false, layout: 'auto', logoUrl: null, headingFont: null, textFont: null, fontFile: null, colors: {}, kicker: null };
  }

  private customAlias(tenantId: string, rel: string) {
    return `brandfile-${tenantId.slice(0, 8)}-${rel.split('/').pop()!.slice(0, 8)}`;
  }

  /** Строка для промптов ИИ-офиса / ИИ-сотрудников. */
  async promptLine(tenantId: string): Promise<string> {
    if (!(await this.enabled(tenantId))) return '';
    return 'Brand overlay is ON: the server puts a headline, a small label and the company logo in the brand font on every post image (or makes a typographic brand card when there is no image). For each post add brand: { headline: "<the core message, ≤ 8 words, in the post language, no hashtags/emojis>", kicker?: "<rubric label, ≤ 3 words>", badge?: "<optional short tag, ≤ 2 words>", layout?: "dark" | "light" | "accent" (typographic brand cards — the default, no image prompt needed) | "photo" (only when a real-looking scene truly helps; then also give an image prompt with a calm empty lower half) }. Mix dark/light/accent across a plan like a real brand grid.';
  }

  // ───────────────────────── шрифты ─────────────────────────

  /** Скачивает TTF из Google Fonts (400/500/600/700, что есть) в uploads/content/_fonts и регистрирует. */
  ensureGoogleFont(family: string): Promise<boolean> {
    const key = family.toLowerCase();
    let p = this.fontState.get(key);
    if (!p) {
      p = this.loadGoogleFont(family).catch((e) => {
        this.log.warn(`font ${family}: ${(e as Error).message}`);
        return false;
      });
      this.fontState.set(key, p);
      // неудачу не кэшируем навсегда (сеть могла моргнуть)
      void p.then((ok) => {
        if (!ok) setTimeout(() => this.fontState.delete(key), 10 * 60_000);
      });
    }
    return p;
  }

  private async loadGoogleFont(family: string): Promise<boolean> {
    const slug = family.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const dir = joinUploadsAbsolute('content/_fonts');
    await mkdir(dir, { recursive: true });
    const have = [400, 500, 600, 700].map((w) => `${dir}/${slug}-${w}.ttf`).filter((f) => existsSync(f));
    if (!have.length) {
      const fam = encodeURIComponent(family).replace(/%20/g, '+');
      let css = '';
      for (const url of [`https://fonts.googleapis.com/css2?family=${fam}:wght@400;500;600;700`, `https://fonts.googleapis.com/css2?family=${fam}:wght@400;700`, `https://fonts.googleapis.com/css2?family=${fam}`]) {
        // без браузерного User-Agent Google отдаёт полный TTF (а не woff2 по кускам)
        const r = await axios.get(url, { timeout: 15_000, responseType: 'text', validateStatus: () => true });
        if (r.status === 200 && /@font-face/.test(String(r.data))) {
          css = String(r.data);
          break;
        }
      }
      if (!css) return false;
      for (const block of css.split('@font-face').slice(1)) {
        const w = Number((block.match(/font-weight:\s*(\d+)/) || [])[1] || 400);
        const src = (block.match(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+\.ttf)\)/) || [])[1];
        if (!src || /font-style:\s*italic/.test(block)) continue;
        const f = await axios.get(src, { responseType: 'arraybuffer', timeout: 30_000 });
        const file = `${dir}/${slug}-${w}.ttf`;
        await writeFile(file, Buffer.from(f.data));
        have.push(file);
      }
    }
    let ok = false;
    for (const f of have) ok = !!GlobalFonts.registerFromPath(f, family) || ok;
    return ok;
  }

  private async fontsFor(tenantId: string, r: Awaited<ReturnType<ContentBrandService['resolved']>>) {
    let heading = r.headingFont;
    let text = r.textFont;
    if (r.fontFile && existsSync(joinUploadsAbsolute(r.fontFile))) {
      const alias = this.customAlias(tenantId, r.fontFile);
      if (!GlobalFonts.has(alias)) GlobalFonts.registerFromPath(joinUploadsAbsolute(r.fontFile), alias);
      heading = alias;
    } else if (!(await this.ensureGoogleFont(heading))) heading = (await this.ensureGoogleFont(FALLBACK_FONT)) ? FALLBACK_FONT : 'DejaVu Sans';
    if (!(await this.ensureGoogleFont(text))) text = (await this.ensureGoogleFont(FALLBACK_FONT)) ? FALLBACK_FONT : 'DejaVu Sans';
    return { heading, text };
  }

  // ───────────────────────── логотип ─────────────────────────

  /** Логотип: обрезаем прозрачные поля; тёмный он или светлый — чтобы на тёмном фоне сделать светлую версию и наоборот. */
  private async logo(rel: string) {
    const abs = joinUploadsAbsolute(rel);
    const st = await stat(abs).catch(() => null);
    if (!st) return null;
    const hit = this.logoCache.get(abs);
    if (hit && hit.mtime === st.mtimeMs) return hit;
    const img = await loadImage(await readFile(abs));
    const c = createCanvas(img.width, img.height);
    const x = c.getContext('2d');
    x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, img.width, img.height).data;
    let minX = img.width, minY = img.height, maxX = -1, maxY = -1, lum = 0, wsum = 0, transparent = 0, n = 0;
    for (let y = 0; y < img.height; y += 2) {
      for (let X = 0; X < img.width; X += 2) {
        const i = (y * img.width + X) * 4;
        const a = d[i + 3] / 255;
        n++;
        if (a < 0.08) {
          transparent++;
          continue;
        }
        if (a > 0.15) {
          minX = Math.min(minX, X);
          maxX = Math.max(maxX, X);
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y);
        }
        lum += ((0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255) * a;
        wsum += a;
      }
    }
    const opaque = transparent / Math.max(1, n) < 0.05;
    const box: [number, number, number, number] = opaque || maxX < 0 ? [0, 0, img.width, img.height] : [minX, minY, maxX - minX + 2, maxY - minY + 2];
    const v = { mtime: st.mtimeMs, img, dark: wsum ? lum / wsum < 0.5 : true, opaque, box };
    this.logoCache.set(abs, v);
    return v;
  }

  private drawLogo(ctx: SKRSContext2D, L: NonNullable<Awaited<ReturnType<ContentBrandService['logo']>>>, x: number, yBottom: number, onDark: boolean, colors: KitColors) {
    const [sx, sy, sw, sh] = L.box;
    // высота ~104px, но и не шире 340px (горизонтальные логотипы)
    const scale = Math.min(104 / sh, 340 / sw);
    const w = Math.round(sw * scale);
    const h = Math.round(sh * scale);
    const y = yBottom - h;
    if (L.opaque) {
      // логотип с фоном (JPG) — аккуратная плашка со скруглением
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 10);
      ctx.clip();
      ctx.drawImage(L.img, sx, sy, sw, sh, x, y, w, h);
      ctx.restore();
      return;
    }
    const needTint = onDark === L.dark; // тёмный логотип на тёмном фоне (или светлый на светлом) → перекрашиваем
    if (!needTint) {
      ctx.drawImage(L.img, sx, sy, sw, sh, x, y, w, h);
      return;
    }
    const t = createCanvas(w, h);
    const tc = t.getContext('2d');
    tc.drawImage(L.img, sx, sy, sw, sh, 0, 0, w, h);
    tc.globalCompositeOperation = 'source-in';
    tc.fillStyle = onDark ? '#FFFFFF' : colors.ink;
    tc.fillRect(0, 0, w, h);
    ctx.drawImage(t, x, y);
  }

  // ───────────────────────── рендер ─────────────────────────

  private wrap(ctx: SKRSContext2D, text: string, maxW: number): string[] {
    // тире и короткие «висячие» знаки не начинают строку — склеиваем с предыдущим словом
    const words = text.replace(/\s+([—–-]|[»)!?:;,.])(?=\s|$)/g, '\u00a0$1').split(/[ \t\n]+/).filter(Boolean);
    const lines: string[] = [];
    let cur = '';
    for (const w of words) {
      const t = cur ? `${cur} ${w}` : w;
      if (ctx.measureText(t).width <= maxW || !cur) cur = t;
      else {
        lines.push(cur);
        cur = w;
      }
    }
    if (cur) lines.push(cur);
    return lines;
  }

  /** Подбор кегля: самый крупный, при котором заголовок влезает в maxLines строк. */
  private fitHeadline(ctx: SKRSContext2D, font: string, text: string, maxW: number, maxLines: number, from: number, to: number) {
    for (let size = from; size >= to; size -= 4) {
      ctx.font = `600 ${size}px "${font}"`;
      const lines = this.wrap(ctx, text, maxW);
      if (lines.length <= maxLines && lines.every((l) => ctx.measureText(l).width <= maxW)) return { size, lines };
    }
    ctx.font = `600 ${to}px "${font}"`;
    return { size: to, lines: this.wrap(ctx, text, maxW).slice(0, maxLines) };
  }

  private glow(ctx: SKRSContext2D, x: number, y: number, r: number, color: string, alpha: number) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, this.rgba(color, alpha));
    g.addColorStop(1, this.rgba(color, 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  private rgba(hex: string, a: number) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }

  async render(tenantId: string, o: { layout: BrandLayout; headline: string; kicker?: string; badge?: string; bg?: Buffer | null }): Promise<Buffer> {
    const kit = await this.row(tenantId);
    const r = await this.resolved(tenantId, kit);
    const fonts = await this.fontsFor(tenantId, r);
    const C = r.colors;
    const layout: BrandLayout = o.layout === 'photo' && !o.bg ? 'dark' : o.layout;
    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext('2d');
    const onDark = layout === 'photo' || layout === 'dark';
    const fg = onDark ? '#FFFFFF' : C.ink;

    // фон
    if (layout === 'photo' && o.bg) {
      const img = await loadImage(o.bg);
      const s = Math.max(W / img.width, H / img.height);
      const dw = img.width * s;
      const dh = img.height * s;
      ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
      // плавная кривая (без видимой «ступеньки» на светлых картинках)
      const g = ctx.createLinearGradient(0, H * 0.18, 0, H);
      for (const [t, a] of [[0, 0], [0.15, 0.08], [0.3, 0.28], [0.45, 0.58], [0.6, 0.82], [0.75, 0.93], [1, 0.97]] as const) g.addColorStop(t, this.rgba(C.ink, a));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    } else if (layout === 'dark') {
      ctx.fillStyle = C.ink;
      ctx.fillRect(0, 0, W, H);
      this.glow(ctx, W * 0.18, H * 0.86, W * 0.5, C.accent, 0.3);
      this.glow(ctx, W * 0.92, H * 0.1, W * 0.7, C.accent2, 0.5);
    } else if (layout === 'light') {
      ctx.fillStyle = C.paper;
      ctx.fillRect(0, 0, W, H);
      this.glow(ctx, W * 0.15, H * 0.12, W * 0.55, C.accent, 0.35);
      this.glow(ctx, W * 0.92, H * 0.88, W * 0.6, C.accent2, 0.22);
    } else {
      ctx.fillStyle = C.accent;
      ctx.fillRect(0, 0, W, H);
      this.glow(ctx, W * 0.85, H * 0.15, W * 0.7, '#FFFFFF', 0.35);
    }

    const maxW = W - P * 2;
    const logoBottom = H - P + 6;

    // рубрика
    const kicker = (o.kicker ?? r.kicker ?? '').toUpperCase().trim();
    const drawKicker = (y: number) => {
      if (!kicker) return;
      ctx.font = `600 24px "${fonts.text}"`;
      try {
        (ctx as any).letterSpacing = '3px';
      } catch {
        /* старые сборки без letterSpacing */
      }
      ctx.fillStyle = onDark ? C.accent : this.rgba(C.ink, 0.62);
      ctx.fillText(kicker, P, y);
      try {
        (ctx as any).letterSpacing = '0px';
      } catch {
        /* — */
      }
    };

    // заголовок
    const headline = o.headline.replace(/\s+/g, ' ').trim();
    const big = layout === 'photo' ? { from: 92, to: 52, lines: 4 } : { from: 116, to: 60, lines: 5 };
    const fit = this.fitHeadline(ctx, fonts.heading, headline, maxW, big.lines, big.from, big.to);
    const lh = Math.round(fit.size * 1.06);
    try {
      (ctx as any).letterSpacing = `${-Math.round(fit.size * 0.03)}px`;
    } catch {
      /* — */
    }
    ctx.font = `600 ${fit.size}px "${fonts.heading}"`;
    ctx.fillStyle = fg;
    ctx.textBaseline = 'alphabetic';
    let yTop: number;
    if (layout === 'photo' || layout === 'accent') {
      // заголовок над логотипом, снизу вверх
      const blockBottom = logoBottom - 104 - 56;
      yTop = blockBottom - lh * fit.lines.length + fit.size;
      if (layout === 'accent') drawKicker(P + 24);
      else drawKicker(yTop - fit.size - 30);
    } else {
      drawKicker(P + 24);
      yTop = P + 24 + 110 + fit.size;
    }
    ctx.font = `600 ${fit.size}px "${fonts.heading}"`;
    ctx.fillStyle = fg;
    try {
      (ctx as any).letterSpacing = `${-Math.round(fit.size * 0.03)}px`;
    } catch {
      /* — */
    }
    fit.lines.forEach((l, i) => ctx.fillText(l, P, yTop + i * lh));
    try {
      (ctx as any).letterSpacing = '0px';
    } catch {
      /* — */
    }

    // бейдж под заголовком (только карточки)
    if (o.badge && layout !== 'photo') {
      ctx.font = `600 26px "${fonts.text}"`;
      const bw = ctx.measureText(o.badge).width + 44;
      const by = yTop + (fit.lines.length - 1) * lh + 48;
      ctx.fillStyle = layout === 'accent' ? C.ink : C.accent;
      ctx.beginPath();
      ctx.roundRect(P, by, bw, 50, 25);
      ctx.fill();
      ctx.fillStyle = layout === 'accent' ? C.accent : C.ink;
      ctx.fillText(o.badge, P + 22, by + 34);
    }

    // логотип
    const L = r.logo ? await this.logo(r.logo.rel).catch(() => null) : null;
    if (L) this.drawLogo(ctx, L, P, logoBottom, onDark, C);

    return canvas.encode('jpeg', 92);
  }

  // ───────────────────────── посты ─────────────────────────

  private pickLayout(kitLayout: string, want: string | undefined, hasBg: boolean, seq: number): BrandLayout {
    if (want && (BRAND_LAYOUTS as readonly string[]).includes(want) && (want !== 'photo' || hasBg)) return want as BrandLayout;
    if ((BRAND_LAYOUTS as readonly string[]).includes(kitLayout) && (kitLayout !== 'photo' || hasBg)) return kitLayout as BrandLayout;
    // «авто»: фирменные карточки по очереди, фото — только когда его попросили явно
    return (['dark', 'light', 'accent'] as const)[seq % 3];
  }

  private headlineOf(o: { headline?: string; title?: string }, text: string) {
    const h = (o.headline || o.title || '').trim();
    if (h) return h.slice(0, 120);
    const first = text.split(/(?<=[.!?])\s|\n/)[0] || text;
    return first.replace(/[#@][\p{L}\d_]+/gu, '').trim().slice(0, 90);
  }

  private async bytesOf(url: string): Promise<Buffer | null> {
    const rel = extractRelativePathFromPublicUrl(url);
    if (!rel) return null;
    return readFile(joinUploadsAbsolute(rel)).catch(() => null);
  }

  /**
   * Собрать бренд-картинку поста. index — какую картинку поста взять фоном (если это уже бренд-картинка —
   * берём её исходник, чтобы не наслаивать); без index или без картинок — карточка без фона, добавляется в пост.
   */
  async applyToPost(
    tenantId: string,
    actor: ContentActor | null,
    postId: string,
    o: { index?: number; layout?: string; headline?: string; kicker?: string; badge?: string; seq?: number; title?: string },
  ) {
    const post = await this.content.getPost(tenantId, postId);
    const media = [...((post.media || []) as MediaItem[])];
    const kit = await this.row(tenantId);
    const i = o.index != null && media[o.index]?.kind === 'image' ? o.index : -1;
    const base = i >= 0 ? media[i] : null;
    const srcUrl = base ? base.brand?.src || (base.brand ? null : base.url) : null;
    const bg = srcUrl ? await this.bytesOf(srcUrl) : null;
    const layout = this.pickLayout(kit?.layout || 'auto', o.layout || (base?.brand && !srcUrl ? base.brand.layout : undefined), !!bg, o.seq ?? 0);
    const prev = base?.brand;
    const ov: BrandOverlay = {
      layout,
      headline: (o.headline?.trim() || prev?.headline || this.headlineOf(o, String(post.text || ''))).slice(0, 160),
      kicker: o.kicker !== undefined ? o.kicker.trim().slice(0, 40) || undefined : prev?.kicker,
      badge: o.badge !== undefined ? o.badge.trim().slice(0, 30) || undefined : prev?.badge,
      src: layout === 'photo' && srcUrl ? srcUrl : srcUrl || undefined,
    };
    if (!ov.headline) throw new BadRequestException('Нужен заголовок для картинки');
    const buf = await this.render(tenantId, { layout, headline: ov.headline, kicker: ov.kicker, badge: ov.badge, bg: layout === 'photo' ? bg : null });
    const saved = await this.content.saveImage(tenantId, buf, '.jpg');
    const item: MediaItem = { url: saved.url, kind: 'image', approved: null, note: 'Brand', brand: ov };
    if (i >= 0) media[i] = item;
    else media.unshift(item);
    const next = media.slice(0, 10);
    if (actor) return this.content.savePost(tenantId, actor, postId, { media: next, format: next.length > 1 && post.format === 'post' ? 'carousel' : post.format });
    await this.q(`UPDATE content_posts SET media = $3::jsonb, updated_at = now() WHERE tenant_id = $1 AND id = $2`, [tenantId, postId, JSON.stringify(next)]);
    return this.content.getPost(tenantId, postId);
  }

  async applyForAi(tenantId: string, postId: string, opts: AiBrandFields & { index?: number; seq?: number; title?: string; rubric?: string }) {
    await this.applyToPost(tenantId, null, postId, {
      index: opts.index,
      layout: opts.layout,
      headline: opts.headline,
      kicker: opts.kicker ?? opts.rubric,
      badge: opts.badge,
      seq: opts.seq,
      title: opts.title,
    });
  }

  /** Новая картинка ИИ (с бренд-стилем из «Мозга») + накладка; заменяет картинку index или добавляется первой. */
  async regenerate(tenantId: string, actor: ContentActor, postId: string, o: { index?: number; prompt?: string; layout?: string; headline?: string; kicker?: string; badge?: string }) {
    const post = await this.content.getPost(tenantId, postId);
    const prompt = String(o.prompt || '').trim() || (await this.promptFromText(tenantId, String(post.text || '')));
    const img = await this.content.aiImage(tenantId, actor.userId, prompt, '1024x1792');
    const media = [...((post.media || []) as MediaItem[])];
    const i = o.index != null && media[o.index] ? o.index : -1;
    if (i >= 0) media[i] = { ...img, brand: media[i].brand ? { ...media[i].brand!, src: img.url } : undefined };
    else media.unshift(img);
    await this.content.savePost(tenantId, actor, postId, { media: media.slice(0, 10) });
    if (!(await this.enabled(tenantId))) return this.content.getPost(tenantId, postId);
    const prev = i >= 0 ? (post.media as MediaItem[])[i]?.brand : undefined;
    return this.applyToPost(tenantId, actor, postId, {
      index: i >= 0 ? i : 0,
      layout: o.layout || 'photo',
      headline: o.headline ?? prev?.headline,
      kicker: o.kicker ?? prev?.kicker,
      badge: o.badge ?? prev?.badge,
      title: post.title,
    });
  }

  /** Промпт картинки по тексту поста (когда человек не написал свой). */
  private async promptFromText(tenantId: string, text: string): Promise<string> {
    const r = await this.content.compose(tenantId, { userId: null, name: 'AI', role: 'owner' } as any, { brief: text.slice(0, 1500), withImage: false }).catch(() => null);
    return r?.imagePrompt || `Calm editorial visual about: ${text.slice(0, 300)}. Empty calm area in the lower half.`;
  }

  async preview(tenantId: string, o: { layout?: string; headline?: string; kicker?: string; badge?: string }) {
    const layout = (BRAND_LAYOUTS as readonly string[]).includes(String(o.layout)) && o.layout !== 'photo' ? (o.layout as BrandLayout) : 'dark';
    const buf = await this.render(tenantId, { layout, headline: String(o.headline || 'Marketing that drives revenue.').slice(0, 160), kicker: o.kicker, badge: o.badge, bg: null });
    return { dataUrl: `data:image/jpeg;base64,${buf.toString('base64')}` };
  }
}
