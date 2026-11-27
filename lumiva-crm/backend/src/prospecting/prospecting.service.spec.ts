import { DataSource } from 'typeorm';
import { GooglePlacesService } from '../sales-panel/google-places.service';
import { WebsiteEmailScraperService } from '../sales-panel/website-email-scraper.service';
import { ProspectingService } from './prospecting.service';

describe('ProspectingService', () => {
  it('stores Text Search results as candidates without fetching Place Details', async () => {
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('UPDATE prospect_usage SET "found"')) return [{ found: 1 }];
      if (sql.includes('INSERT INTO prospects')) return [{ id: 'prospect-1' }];
      return [];
    });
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
    };
    const service = new ProspectingService(
      { query } as unknown as DataSource,
      places as unknown as GooglePlacesService,
      {} as WebsiteEmailScraperService,
    );

    const result = await service.searchInto(
      'tenant-1',
      'folder-1',
      'Germany',
      'Berlin',
      'Cafe',
      20,
      { userId: 'user-1' },
    );

    expect(result).toMatchObject({ added: 1, spent: 1, error: null });
    expect(places.fetchDetails).not.toHaveBeenCalled();
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('"gLat", "gLng", "gDetailsFetchedAt"'),
      expect.arrayContaining(['place-1', 10, 20, null]),
    );
  });

  it('does not re-fetch contacts that are already current', async () => {
    const prospect = {
      id: 'prospect-1',
      tenantId: 'tenant-1',
      placeId: 'place-1',
      gDetailsFetchedAt: new Date(),
      gPhone: '+123456789',
    };
    const query = jest.fn(async () => [prospect]);
    const places = { fetchDetails: jest.fn() };
    const service = new ProspectingService(
      { query } as unknown as DataSource,
      places as unknown as GooglePlacesService,
      {} as WebsiteEmailScraperService,
    );

    await expect(service.getProspectContacts('tenant-1', 'prospect-1', 'user-1')).resolves.toBe(
      prospect,
    );
    expect(places.fetchDetails).not.toHaveBeenCalled();
  });
});
