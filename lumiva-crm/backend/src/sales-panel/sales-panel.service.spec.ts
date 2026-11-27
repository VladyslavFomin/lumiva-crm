import { Repository } from 'typeorm';
import { SalesProspect } from './sales-prospect.entity';
import { GooglePlacesService } from './google-places.service';
import { SalesPanelService } from './sales-panel.service';
import { WebsiteEmailScraperService } from './website-email-scraper.service';

describe('SalesPanelService', () => {
  const context = { tenantId: null, userId: 'admin-1', source: 'sales_panel' as const };

  it('persists Text Search fields without fetching Place Details', async () => {
    const saved: Partial<SalesProspect> = {};
    const places = {
      textSearch: jest.fn(async () => ({
        results: [
          {
            placeId: 'place-1',
            name: 'Example',
            formattedAddress: 'Main Street',
            lat: 10,
            lng: 20,
            rating: 4.5,
            userRatingsTotal: 42,
            googleMapsUrl: 'https://maps.google.com/?q=place-1',
          },
        ],
        nextPageToken: null,
      })),
      fetchDetails: jest.fn(),
      getTodayUsageSnapshot: jest.fn(async () => ({
        placesTextSearchCalls: 1,
        placesDetailsCalls: 0,
        dailyDetailsCap: 300,
      })),
    };
    const repository = {
      query: jest.fn(async (_sql: string, values: unknown[]) => {
        Object.assign(
          saved,
          {
            placeId: values[0],
            name: values[1],
            formattedAddress: values[2],
            searchCity: values[3],
            searchBusinessType: values[4],
            lat: values[5],
            lng: values[6],
            rating: values[7],
            userRatingsTotal: values[8],
            googleMapsUrl: values[9],
          },
          { id: 'prospect-1' },
        );
        return undefined;
      }),
      findOne: jest.fn(async () => saved as SalesProspect),
    };
    const service = new SalesPanelService(
      repository as unknown as Repository<SalesProspect>,
      places as unknown as GooglePlacesService,
      {} as WebsiteEmailScraperService,
    );

    const result = await service.search({
      city: 'Berlin',
      businessType: 'Cafe',
      context,
    });

    expect(result.prospects[0]).toMatchObject({
      name: 'Example',
      formattedAddress: 'Main Street',
      lat: 10,
      lng: 20,
      rating: '4.5',
      userRatingsTotal: 42,
    });
    expect(places.fetchDetails).not.toHaveBeenCalled();
  });

  it('returns recent saved contacts without another Place Details request', async () => {
    const prospect = {
      id: 'prospect-1',
      placeId: 'place-1',
      detailsFetchedAt: new Date(),
      phone: '+123456789',
    } as SalesProspect;
    const repository = { findOne: jest.fn(async () => prospect) };
    const places = { fetchDetails: jest.fn() };
    const service = new SalesPanelService(
      repository as unknown as Repository<SalesProspect>,
      places as unknown as GooglePlacesService,
      {} as WebsiteEmailScraperService,
    );

    await expect(service.getContacts('prospect-1', context)).resolves.toBe(prospect);
    expect(places.fetchDetails).not.toHaveBeenCalled();
  });
});
