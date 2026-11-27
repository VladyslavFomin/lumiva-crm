import axios from 'axios';
import { ConfigService } from '@nestjs/config';
import { DataSource, Repository } from 'typeorm';
import { GooglePlacesControlsService } from './google-places-controls.service';
import { GooglePlacesSearchCache } from './google-places-search-cache.entity';
import { GooglePlacesService, PLACES_NEW_SEARCH_FIELD_MASK } from './google-places.service';
import { SalesApiUsage } from './sales-api-usage.entity';

describe('GooglePlacesService', () => {
  afterEach(() => jest.restoreAllMocks());

  it('uses the Places API New field mask and serves repeated searches from cache', async () => {
    const cache = new Map<string, GooglePlacesSearchCache>();
    const cacheRepo = {
      findOne: jest.fn(async ({ where }: { where: { cacheKey: string } }) => cache.get(where.cacheKey) || null),
      create: jest.fn((value) => value),
      save: jest.fn(async (value: GooglePlacesSearchCache) => {
        cache.set(value.cacheKey, value);
        return value;
      }),
      delete: jest.fn(async ({ cacheKey }: { cacheKey: string }) => cache.delete(cacheKey)),
    };
    const usage = {
      usageDate: new Date().toISOString().slice(0, 10),
      placesTextSearchCalls: 0,
      placesDetailsCalls: 0,
    };
    const usageRepo = {
      findOne: jest.fn(async () => usage),
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => value),
    };
    const activeLocks = new Set<string>();
    const dataSource = {
      query: jest.fn(async (sql: string, values: string[]) => {
        const key = values[0];
        if (sql.includes('INSERT INTO')) {
          if (activeLocks.has(key)) return [];
          activeLocks.add(key);
          return [{ lockKey: key }];
        }
        activeLocks.delete(key);
        return [];
      }),
    };
    const controls = {
      apiMode: jest.fn(() => 'new'),
      reserve: jest.fn(async () => ({ id: 'reservation-1', estimatedCostUsd: 0.035, skuNames: [] })),
      markResult: jest.fn(async () => undefined),
    };
    const config = {
      get: jest.fn((key: string, fallback?: unknown) =>
        key === 'GOOGLE_PLACES_API_KEY' ? 'test-key' : fallback,
      ),
    };
    jest.spyOn(axios, 'post').mockResolvedValue({
      data: {
        places: [
          {
            id: 'place-1',
            displayName: { text: 'Example business' },
            formattedAddress: '1 Main Street',
            location: { latitude: 10, longitude: 20 },
            rating: 4.7,
            userRatingCount: 123,
          },
        ],
        nextPageToken: 'next-page',
      },
    } as never);

    const service = new GooglePlacesService(
      usageRepo as unknown as Repository<SalesApiUsage>,
      cacheRepo as unknown as Repository<GooglePlacesSearchCache>,
      dataSource as unknown as DataSource,
      config as unknown as ConfigService,
      controls as unknown as GooglePlacesControlsService,
    );
    const context = { tenantId: 'tenant-1', userId: 'user-1', source: 'prospecting' as const };

    const [first, repeated] = await Promise.all([
      service.textSearch('Berlin', 'Cafe', undefined, context),
      service.textSearch('Berlin', 'Cafe', undefined, context),
    ]);

    expect(first).toEqual({
      results: [
        {
          placeId: 'place-1',
          name: 'Example business',
          formattedAddress: '1 Main Street',
          lat: 10,
          lng: 20,
          rating: 4.7,
          userRatingsTotal: 123,
          googleMapsUrl: null,
        },
      ],
      nextPageToken: 'next-page',
    });
    expect(repeated).toEqual(first);
    expect(axios.post).toHaveBeenCalledTimes(1);
    expect(axios.post).toHaveBeenCalledWith(
      'https://places.googleapis.com/v1/places:searchText',
      { textQuery: 'Cafe in Berlin' },
      expect.objectContaining({
        headers: expect.objectContaining({
          'X-Goog-Api-Key': 'test-key',
          'X-Goog-FieldMask': PLACES_NEW_SEARCH_FIELD_MASK,
        }),
      }),
    );
    expect(controls.reserve).toHaveBeenCalledTimes(1);
  });
});
