import { createHash, randomUUID } from 'crypto';
import { ServiceUnavailableException, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import axios from 'axios';
import { SalesApiUsage } from './sales-api-usage.entity';
import {
  GooglePlacesControlsService,
  type GooglePlacesMethod,
  type GooglePlacesRequestContext,
} from './google-places-controls.service';
import { GooglePlacesSearchCache } from './google-places-search-cache.entity';

export interface GooglePlaceSearchResult {
  placeId: string;
  name: string;
  formattedAddress: string | null;
  lat: number | null;
  lng: number | null;
  rating: number | null;
  userRatingsTotal: number | null;
  googleMapsUrl?: string | null;
}

export interface GooglePlaceDetails {
  placeId: string;
  name: string;
  formattedAddress: string | null;
  phone: string | null;
  website: string | null;
  googleMapsUrl: string | null;
  lat: number | null;
  lng: number | null;
  rating: number | null;
  userRatingsTotal: number | null;
  raw: Record<string, unknown>;
}

export const PLACES_NEW_SEARCH_FIELD_MASK =
  'places.id,places.displayName,places.formattedAddress,places.location,places.rating,places.userRatingCount,places.googleMapsUri,nextPageToken';
export const PLACES_NEW_DETAILS_FIELD_MASK =
  'id,displayName,formattedAddress,location,nationalPhoneNumber,internationalPhoneNumber,websiteUri,googleMapsUri';

const TEXT_SEARCH_URL = 'https://maps.googleapis.com/maps/api/place/textsearch/json';
const DETAILS_URL = 'https://maps.googleapis.com/maps/api/place/details/json';
const TEXT_SEARCH_NEW_URL = 'https://places.googleapis.com/v1/places:searchText';
const DETAILS_NEW_URL = 'https://places.googleapis.com/v1/places';
const LEGACY_DETAILS_FIELDS =
  'name,formatted_phone_number,international_phone_number,website,formatted_address,url,geometry,rating,user_ratings_total';
const LEGACY_SEARCH_FIELD_MASK = 'legacy Text Search response fields';
const LEGACY_USER_ID = 'system:legacy-caller';
const DEFAULT_DETAILS_CACHE_TTL_SECONDS = 30 * 24 * 60 * 60;
const MAX_PLACES_CACHE_TTL_SECONDS = 30 * 24 * 60 * 60;

type JsonRecord = Record<string, unknown>;
type TextSearchResponse = {
  results: GooglePlaceSearchResult[];
  nextPageToken: string | null;
};

const record = (value: unknown): JsonRecord =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonRecord) : {};

const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const numeric = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

const nestedText = (value: unknown): string | null => text(record(value).text);

const errorMessage = (data: unknown): string => {
  const body = record(data);
  return text(body.error_message) || text(record(body.error).message) || '';
};

@Injectable()
export class GooglePlacesService {
  private readonly logger = new Logger(GooglePlacesService.name);

  constructor(
    @InjectRepository(SalesApiUsage)
    private readonly usageRepo: Repository<SalesApiUsage>,
    @InjectRepository(GooglePlacesSearchCache)
    private readonly cacheRepo: Repository<GooglePlacesSearchCache>,
    private readonly dataSource: DataSource,
    private readonly config: ConfigService,
    private readonly controls: GooglePlacesControlsService,
  ) {}

  private get apiKey(): string {
    const key = this.config.get<string>('GOOGLE_PLACES_API_KEY') || process.env.GOOGLE_PLACES_API_KEY;
    if (!key) {
      throw new Error(
        'GOOGLE_PLACES_API_KEY is not configured — add it to backend/.env to use business search.',
      );
    }
    return key;
  }

  private defaultContext(): GooglePlacesRequestContext {
    return { tenantId: null, userId: LEGACY_USER_ID, source: 'sales_panel' };
  }

  private ttlSeconds(key: string, fallback: number): number {
    const value = Number(this.config.get<string | number>(key, fallback));
    if (!Number.isFinite(value) || value <= 0) {
      throw new Error(`${key} must be a positive number`);
    }
    if (value > MAX_PLACES_CACHE_TTL_SECONDS) {
      throw new Error(`${key} must not exceed the 30-day Google Places cache limit`);
    }
    return value;
  }

  async getTodayUsageSnapshot(): Promise<{
    placesTextSearchCalls: number;
    placesDetailsCalls: number;
    dailyDetailsCap: number;
  }> {
    const usage = await this.controls.getTodayUsage(null);
    const dailyDetailsCap = Number(
      this.config.get<string | number>('GOOGLE_PLACES_DETAILS_LIMIT_GLOBAL_DAILY', 300),
    );
    return {
      placesTextSearchCalls: usage.searchRequests,
      placesDetailsCalls: usage.detailsRequests,
      dailyDetailsCap,
    };
  }

  async textSearch(
    city: string,
    businessType: string,
    pageToken?: string,
    context: GooglePlacesRequestContext = this.defaultContext(),
  ): Promise<TextSearchResponse> {
    const apiVersion = this.controls.apiMode();
    const query = `${businessType.trim().replace(/\s+/g, ' ')} in ${city.trim().replace(/\s+/g, ' ')}`;
    const cacheRequestKey = JSON.stringify({
      apiVersion,
      query: query.toLowerCase(),
      pageToken: pageToken || null,
      fieldMask:
        apiVersion === 'new' ? PLACES_NEW_SEARCH_FIELD_MASK : LEGACY_SEARCH_FIELD_MASK,
    });

    return this.withCacheAndLock(
      context,
      `search:${cacheRequestKey}`,
      this.ttlSeconds('GOOGLE_PLACES_SEARCH_CACHE_TTL_SECONDS', 300),
      async (markExternalAttempt) => {
        const fieldMask =
          apiVersion === 'new' ? PLACES_NEW_SEARCH_FIELD_MASK : LEGACY_SEARCH_FIELD_MASK;
        const reservation = await this.controls.reserve(
          context,
          'search',
          apiVersion,
          fieldMask,
        );
        try {
          markExternalAttempt();
          const response =
            apiVersion === 'new'
              ? await this.searchNew(query, pageToken)
              : await this.searchLegacy(query, pageToken);
          await this.markReservation(reservation.id, true);
          await this.incrementLegacyUsage('search').catch((error: unknown) =>
            this.logger.error('Failed to update legacy Places usage counters', error instanceof Error ? error.stack : undefined),
          );
          return response;
        } catch (error) {
          await this.markReservation(reservation.id, false);
          throw error;
        }
      },
    );
  }

  async fetchDetails(
    placeId: string,
    context: GooglePlacesRequestContext = this.defaultContext(),
  ): Promise<GooglePlaceDetails> {
    const apiVersion = this.controls.apiMode();
    const fieldMask =
      apiVersion === 'new' ? PLACES_NEW_DETAILS_FIELD_MASK : LEGACY_DETAILS_FIELDS;
    return this.withCacheAndLock(
      context,
      `details:${apiVersion}:${placeId}`,
      this.ttlSeconds(
        'GOOGLE_PLACES_DETAILS_CACHE_TTL_SECONDS',
        DEFAULT_DETAILS_CACHE_TTL_SECONDS,
      ),
      async (markExternalAttempt) => {
        const reservation = await this.controls.reserve(
          context,
          'details',
          apiVersion,
          fieldMask,
        );
        try {
          markExternalAttempt();
          const details =
            apiVersion === 'new'
              ? await this.fetchDetailsNew(placeId)
              : await this.fetchDetailsLegacy(placeId);
          await this.markReservation(reservation.id, true);
          await this.incrementLegacyUsage('details').catch((error: unknown) =>
            this.logger.error('Failed to update legacy Places usage counters', error instanceof Error ? error.stack : undefined),
          );
          return details;
        } catch (error) {
          await this.markReservation(reservation.id, false);
          throw error;
        }
      },
    );
  }

  private async searchNew(query: string, pageToken?: string): Promise<TextSearchResponse> {
    const { data } = await axios.post<unknown>(
      TEXT_SEARCH_NEW_URL,
      {
        textQuery: query,
        ...(pageToken ? { pageToken } : {}),
      },
      {
        headers: {
          'X-Goog-Api-Key': this.apiKey,
          'X-Goog-FieldMask': PLACES_NEW_SEARCH_FIELD_MASK,
          'Content-Type': 'application/json',
        },
        timeout: 10000,
      },
    );
    const body = record(data);
    const results = Array.isArray(body.places) ? body.places : [];
    return {
      results: results.map((item) => {
        const place = record(item);
        const location = record(place.location);
        return {
          placeId: text(place.id) || '',
          name: nestedText(place.displayName) || '',
          formattedAddress: text(place.formattedAddress),
          lat: numeric(location.latitude),
          lng: numeric(location.longitude),
          rating: numeric(place.rating),
          userRatingsTotal: numeric(place.userRatingCount),
          googleMapsUrl: text(place.googleMapsUri),
        };
      }),
      nextPageToken: text(body.nextPageToken),
    };
  }

  private async searchLegacy(query: string, pageToken?: string): Promise<TextSearchResponse> {
    const params: Record<string, string> = pageToken
      ? { pagetoken: pageToken, key: this.apiKey }
      : { query, key: this.apiKey };
    const { data } = await axios.get<unknown>(TEXT_SEARCH_URL, { params, timeout: 10000 });
    const body = record(data);
    const status = text(body.status);
    if (status !== 'OK' && status !== 'ZERO_RESULTS') {
      throw new Error(`Google Places Text Search error: ${status || 'unknown'} ${errorMessage(data)}`.trim());
    }
    const results = Array.isArray(body.results) ? body.results : [];
    return {
      results: results.map((item) => {
        const place = record(item);
        const geometry = record(place.geometry);
        const location = record(geometry.location);
        return {
          placeId: text(place.place_id) || '',
          name: text(place.name) || '',
          formattedAddress: text(place.formatted_address),
          lat: numeric(location.lat),
          lng: numeric(location.lng),
          rating: numeric(place.rating),
          userRatingsTotal: numeric(place.user_ratings_total),
          googleMapsUrl: text(place.url),
        };
      }),
      nextPageToken: text(body.next_page_token),
    };
  }

  private async fetchDetailsNew(placeId: string): Promise<GooglePlaceDetails> {
    const { data } = await axios.get<unknown>(
      `${DETAILS_NEW_URL}/${encodeURIComponent(placeId)}`,
      {
        headers: {
          'X-Goog-Api-Key': this.apiKey,
          'X-Goog-FieldMask': PLACES_NEW_DETAILS_FIELD_MASK,
        },
        timeout: 10000,
      },
    );
    const body = record(data);
    const location = record(body.location);
    return {
      placeId,
      name: nestedText(body.displayName) || '',
      formattedAddress: text(body.formattedAddress),
      phone: text(body.nationalPhoneNumber) || text(body.internationalPhoneNumber),
      website: text(body.websiteUri),
      googleMapsUrl: text(body.googleMapsUri),
      lat: numeric(location.latitude),
      lng: numeric(location.longitude),
      rating: numeric(body.rating),
      userRatingsTotal: numeric(body.userRatingCount),
      raw: body,
    };
  }

  private async fetchDetailsLegacy(placeId: string): Promise<GooglePlaceDetails> {
    const params = { place_id: placeId, fields: LEGACY_DETAILS_FIELDS, key: this.apiKey };
    const { data } = await axios.get<unknown>(DETAILS_URL, { params, timeout: 10000 });
    const body = record(data);
    const status = text(body.status);
    if (status !== 'OK') {
      throw new Error(`Google Places Details error: ${status || 'unknown'} ${errorMessage(data)}`.trim());
    }

    const result = record(body.result);
    const geometry = record(result.geometry);
    const location = record(geometry.location);
    return {
      placeId,
      name: text(result.name) || '',
      formattedAddress: text(result.formatted_address),
      phone: text(result.formatted_phone_number) || text(result.international_phone_number),
      website: text(result.website),
      googleMapsUrl: text(result.url),
      lat: numeric(location.lat),
      lng: numeric(location.lng),
      rating: numeric(result.rating),
      userRatingsTotal: numeric(result.user_ratings_total),
      raw: result,
    };
  }

  private async incrementLegacyUsage(method: GooglePlacesMethod): Promise<void> {
    const usageDate = new Date().toISOString().slice(0, 10);
    let usage = await this.usageRepo.findOne({ where: { usageDate } });
    if (!usage) {
      usage = this.usageRepo.create({
        usageDate,
        placesTextSearchCalls: 0,
        placesDetailsCalls: 0,
      });
    }
    if (method === 'search') usage.placesTextSearchCalls += 1;
    else usage.placesDetailsCalls += 1;
    await this.usageRepo.save(usage);
  }

  private async markReservation(reservationId: string, success: boolean): Promise<void> {
    try {
      await this.controls.markResult(reservationId, success);
    } catch (error) {
      this.logger.error(
        `Failed to update Google Places reservation ${reservationId}`,
        error instanceof Error ? error.stack : undefined,
      );
    }
  }

  private async withCacheAndLock<T>(
    context: GooglePlacesRequestContext,
    requestKey: string,
    ttlSeconds: number,
    operation: (markExternalAttempt: () => void) => Promise<T>,
  ): Promise<T> {
    const scopeId = context.tenantId ? `tenant:${context.tenantId}` : 'platform';
    const cacheKey = createHash('sha256')
      .update(`${scopeId}:${requestKey}`)
      .digest('hex');
    const cached = await this.readCache<T>(cacheKey);
    if (cached !== null) return cached;

    const ownerToken = randomUUID();
    const acquired = await this.acquireLock(cacheKey, ownerToken);
    if (!acquired) {
      for (let attempt = 0; attempt < 48; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 250));
        const result = await this.readCache<T>(cacheKey);
        if (result !== null) return result;
        if (await this.acquireLock(cacheKey, ownerToken)) {
          return this.runWithLock(scopeId, cacheKey, ownerToken, ttlSeconds, operation);
        }
      }
      throw new ServiceUnavailableException(
        'An identical Google Places request is still in progress; retry shortly',
      );
    }
    return this.runWithLock(scopeId, cacheKey, ownerToken, ttlSeconds, operation);
  }

  private async runWithLock<T>(
    scopeId: string,
    cacheKey: string,
    ownerToken: string,
    ttlSeconds: number,
    operation: (markExternalAttempt: () => void) => Promise<T>,
  ): Promise<T> {
    let completed = false;
    let externalAttempted = false;
    try {
      const cached = await this.readCache<T>(cacheKey);
      if (cached !== null) {
        completed = true;
        return cached;
      }
      const result = await operation(() => {
        externalAttempted = true;
      });
      const cache = this.cacheRepo.create({
        cacheKey,
        scopeId,
        response: result as unknown as Record<string, unknown>,
        expiresAt: new Date(Date.now() + ttlSeconds * 1000),
      });
      await this.cacheRepo.save(cache);
      completed = true;
      return result;
    } finally {
      if (completed) {
        await this.dataSource.query(
          `DELETE FROM "google_places_request_locks" WHERE "lockKey" = $1 AND "ownerToken" = $2`,
          [cacheKey, ownerToken],
        );
      } else if (externalAttempted) {
        await this.dataSource.query(
          `UPDATE "google_places_request_locks"
              SET "lockedUntil" = now() + interval '30 seconds'
            WHERE "lockKey" = $1 AND "ownerToken" = $2`,
          [cacheKey, ownerToken],
        );
      } else {
        await this.dataSource.query(
          `DELETE FROM "google_places_request_locks" WHERE "lockKey" = $1 AND "ownerToken" = $2`,
          [cacheKey, ownerToken],
        );
      }
    }
  }

  private async readCache<T>(cacheKey: string): Promise<T | null> {
    const cache = await this.cacheRepo.findOne({ where: { cacheKey } });
    if (!cache) return null;
    if (cache.expiresAt.getTime() <= Date.now()) {
      await this.cacheRepo.delete({ cacheKey });
      return null;
    }
    return cache.response as T;
  }

  private async acquireLock(lockKey: string, ownerToken: string): Promise<boolean> {
    const rows = (await this.dataSource.query(
      `INSERT INTO "google_places_request_locks" ("lockKey", "ownerToken", "lockedUntil")
       VALUES ($1, $2, now() + interval '30 seconds')
       ON CONFLICT ("lockKey") DO UPDATE
         SET "ownerToken" = EXCLUDED."ownerToken", "lockedUntil" = EXCLUDED."lockedUntil"
         WHERE "google_places_request_locks"."lockedUntil" <= now()
       RETURNING "lockKey"`,
      [lockKey, ownerToken],
    )) as Array<{ lockKey: string }>;
    return rows.length > 0;
  }

  @Cron('17 * * * *')
  async purgeExpiredRequestState(): Promise<void> {
    const now = new Date();
    await Promise.all([
      this.dataSource.query(
        `DELETE FROM "google_places_search_cache" WHERE "expiresAt" <= $1`,
        [now],
      ),
      this.dataSource.query(
        `DELETE FROM "google_places_request_locks" WHERE "lockedUntil" <= $1`,
        [now],
      ),
    ]);
  }
}
