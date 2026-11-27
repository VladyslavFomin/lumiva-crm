import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SalesProspect } from './sales-prospect.entity';
import {
  GooglePlacesService,
  type GooglePlaceSearchResult,
} from './google-places.service';
import type { GooglePlacesRequestContext } from './google-places-controls.service';
import { WebsiteEmailScraperService } from './website-email-scraper.service';
import { ListProspectsDto } from './dto/list-prospects.dto';

const SEARCH_CONCURRENCY = 5;
const DETAILS_STALE_MS = 30 * 24 * 60 * 60 * 1000;

@Injectable()
export class SalesPanelService {
  constructor(
    @InjectRepository(SalesProspect)
    private readonly prospectRepo: Repository<SalesProspect>,
    private readonly places: GooglePlacesService,
    private readonly emailScraper: WebsiteEmailScraperService,
  ) {}

  async search(params: {
    city: string;
    businessType: string;
    pageToken?: string;
    refresh?: boolean;
    context: GooglePlacesRequestContext;
  }) {
    const { city, businessType, pageToken, context } = params;
    const { results, nextPageToken } = await this.places.textSearch(
      city,
      businessType,
      pageToken,
      context,
    );

    const prospects = await this.mapWithConcurrency(results, SEARCH_CONCURRENCY, async (result) => {
      return this.upsertFromSearchResult(result, city, businessType);
    });

    const usage = await this.places.getTodayUsageSnapshot();

    return { prospects, nextPageToken, quotaExceeded: false, usage };
  }

  /** Runs `fn` over `items` with at most `limit` in flight at once. */
  private async mapWithConcurrency<T, R>(
    items: T[],
    limit: number,
    fn: (item: T) => Promise<R>,
  ): Promise<R[]> {
    const results: R[] = new Array(items.length);
    let next = 0;
    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const current = next++;
        results[current] = await fn(items[current]);
      }
    });
    await Promise.all(workers);
    return results;
  }

  private async upsertFromSearchResult(
    result: GooglePlaceSearchResult,
    city: string,
    businessType: string,
  ): Promise<SalesProspect> {
    await this.prospectRepo.query(
      `INSERT INTO "sales_prospects"
          ("placeId", "name", "formattedAddress", "searchCity", "searchBusinessType",
           "lat", "lng", "rating", "userRatingsTotal", "googleMapsUrl")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT ("placeId") DO UPDATE SET
          "name" = COALESCE(EXCLUDED."name", "sales_prospects"."name"),
          "formattedAddress" = COALESCE(EXCLUDED."formattedAddress", "sales_prospects"."formattedAddress"),
          "searchCity" = EXCLUDED."searchCity",
          "searchBusinessType" = EXCLUDED."searchBusinessType",
          "lat" = COALESCE(EXCLUDED."lat", "sales_prospects"."lat"),
          "lng" = COALESCE(EXCLUDED."lng", "sales_prospects"."lng"),
          "rating" = COALESCE(EXCLUDED."rating", "sales_prospects"."rating"),
          "userRatingsTotal" = COALESCE(EXCLUDED."userRatingsTotal", "sales_prospects"."userRatingsTotal"),
          "googleMapsUrl" = COALESCE(EXCLUDED."googleMapsUrl", "sales_prospects"."googleMapsUrl"),
          "updatedAt" = now()`,
      [
        result.placeId,
        result.name || 'Unknown business',
        result.formattedAddress,
        city,
        businessType,
        result.lat,
        result.lng,
        result.rating != null ? String(result.rating) : null,
        result.userRatingsTotal,
        result.googleMapsUrl ?? null,
      ],
    );
    const prospect = await this.prospectRepo.findOne({ where: { placeId: result.placeId } });
    if (!prospect) throw new Error(`Failed to persist Google Place ${result.placeId}`);
    return prospect;
  }

  async getContacts(id: string, context: GooglePlacesRequestContext): Promise<SalesProspect> {
    const prospect = await this.prospectRepo.findOne({ where: { id } });
    if (!prospect) throw new NotFoundException('Prospect not found');
    if (
      prospect.detailsFetchedAt &&
      Date.now() - prospect.detailsFetchedAt.getTime() < DETAILS_STALE_MS
    ) {
      return prospect;
    }

    const details = await this.places.fetchDetails(prospect.placeId, context);
    let email = prospect.email;
    let emailStatus = prospect.emailStatus;
    let emailScrapedAt = prospect.emailScrapedAt;
    const websiteChanged = prospect.website !== details.website;
    if (details.website && (websiteChanged || emailStatus === 'unknown')) {
      const scraped = await this.emailScraper.findBusinessEmail(details.website);
      email = scraped.email;
      emailStatus = scraped.status;
      emailScrapedAt = new Date();
    } else if (!details.website && !email) {
      emailStatus = 'not_found';
    }

    prospect.name = details.name || prospect.name;
    prospect.formattedAddress = details.formattedAddress ?? prospect.formattedAddress;
    prospect.phone = details.phone ?? prospect.phone;
    prospect.website = details.website ?? prospect.website;
    prospect.email = email;
    prospect.emailStatus = emailStatus;
    prospect.emailScrapedAt = emailScrapedAt;
    prospect.lat = details.lat ?? prospect.lat;
    prospect.lng = details.lng ?? prospect.lng;
    prospect.rating =
      details.rating != null ? String(details.rating) : prospect.rating;
    prospect.userRatingsTotal = details.userRatingsTotal ?? prospect.userRatingsTotal;
    prospect.googleMapsUrl = details.googleMapsUrl ?? prospect.googleMapsUrl;
    prospect.rawPlaceDetails = details.raw;
    prospect.detailsFetchedAt = new Date();
    return this.prospectRepo.save(prospect);
  }

  async list(query: ListProspectsDto) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 50;

    const qb = this.prospectRepo.createQueryBuilder('p');
    if (query.status) qb.andWhere('p."outreachStatus" = :status', { status: query.status });
    if (query.city) qb.andWhere('p."searchCity" ILIKE :city', { city: `%${query.city}%` });
    if (query.businessType) {
      qb.andWhere('p."searchBusinessType" ILIKE :bt', { bt: `%${query.businessType}%` });
    }
    if (query.search) {
      qb.andWhere(
        '(p.name ILIKE :s OR p."formattedAddress" ILIKE :s OR p.email ILIKE :s)',
        { s: `%${query.search}%` },
      );
    }
    if (query.hasWebsite !== undefined) {
      qb.andWhere(query.hasWebsite === 'true' ? 'p.website IS NOT NULL' : 'p.website IS NULL');
    }
    if (query.hasEmail !== undefined) {
      qb.andWhere(query.hasEmail === 'true' ? 'p.email IS NOT NULL' : 'p.email IS NULL');
    }
    if (query.hasPhone !== undefined) {
      qb.andWhere(query.hasPhone === 'true' ? 'p.phone IS NOT NULL' : 'p.phone IS NULL');
    }
    qb.orderBy('p."updatedAt"', 'DESC');
    qb.skip((page - 1) * pageSize).take(pageSize);

    const [items, total] = await qb.getManyAndCount();
    return { items, total, page, pageSize };
  }

  async findOne(id: string): Promise<SalesProspect | null> {
    return this.prospectRepo.findOne({ where: { id } });
  }

  async markContacted(id: string): Promise<SalesProspect | null> {
    const prospect = await this.prospectRepo.findOne({ where: { id } });
    if (!prospect) return null;
    if (prospect.outreachStatus === 'not_contacted') {
      prospect.outreachStatus = 'sent';
    }
    prospect.lastContactedAt = new Date();
    return this.prospectRepo.save(prospect);
  }

  /** Reviewed and rejected as unsuitable — no email involved, just excludes it from future work. */
  async markSkipped(id: string): Promise<SalesProspect | null> {
    const prospect = await this.prospectRepo.findOne({ where: { id } });
    if (!prospect) return null;
    prospect.outreachStatus = 'skipped';
    return this.prospectRepo.save(prospect);
  }

  /** Undo — puts a skipped business back into the working pool. */
  async unmarkSkipped(id: string): Promise<SalesProspect | null> {
    const prospect = await this.prospectRepo.findOne({ where: { id } });
    if (!prospect) return null;
    if (prospect.outreachStatus === 'skipped') {
      prospect.outreachStatus = 'not_contacted';
    }
    return this.prospectRepo.save(prospect);
  }
}
