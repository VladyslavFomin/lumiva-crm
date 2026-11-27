import { ConfigService } from '@nestjs/config';
import { DataSource, Repository } from 'typeorm';
import { NotificationsService } from '../notifications/notifications.service';
import { GooglePlacesBudget } from './google-places-budget.entity';
import { GooglePlacesControlsService } from './google-places-controls.service';
import { GooglePlacesUsageEvent } from './google-places-usage-event.entity';

describe('GooglePlacesControlsService', () => {
  const createService = (config: Record<string, string> = {}) => {
    const get = jest.fn((key: string, fallback: string) => config[key] ?? fallback);
    return new GooglePlacesControlsService(
      {} as DataSource,
      { get } as unknown as ConfigService,
      {} as Repository<GooglePlacesBudget>,
      {} as Repository<GooglePlacesUsageEvent>,
      {} as NotificationsService,
    );
  };

  it('uses the Enterprise Text Search SKU when search results include rating data', () => {
    const service = createService();
    const quote = service['quote'](
      'search',
      'new',
      'places.id,places.displayName,places.rating,places.userRatingCount',
    );

    expect(quote).toEqual([{ name: 'Places API Text Search Enterprise', usdPer1000: 35 }]);
  });

  it('does not charge for an IDs-only Text Search mask', () => {
    const service = createService();

    expect(service['quote']('search', 'new', 'places.id,nextPageToken')).toEqual([
      { name: 'Places API Text Search Essentials (IDs Only)', usdPer1000: 0 },
    ]);
  });

  it('uses the Enterprise Place Details SKU for contact fields', () => {
    const service = createService();

    expect(
      service['quote']('details', 'new', 'id,displayName,nationalPhoneNumber,websiteUri'),
    ).toEqual([{ name: 'Places API Place Details Enterprise', usdPer1000: 20 }]);
  });

  it('estimates Legacy Text Search with the search and atmosphere SKUs only', () => {
    const service = createService();

    expect(service['quote']('search', 'legacy', 'legacy Text Search response fields')).toEqual([
      { name: 'Places - Text Search (Legacy)', usdPer1000: 32 },
      { name: 'Atmosphere Data (Legacy)', usdPer1000: 5 },
    ]);
  });

  it('rejects invalid API modes and warning thresholds', () => {
    expect(() => createService({ GOOGLE_PLACES_API_MODE: 'invalid' }).apiMode()).toThrow(
      'GOOGLE_PLACES_API_MODE must be "legacy" or "new"',
    );
    expect(() =>
      createService({ GOOGLE_PLACES_BUDGET_WARNING_FRACTION: '1.1' })['limits'](),
    ).toThrow('GOOGLE_PLACES_BUDGET_WARNING_FRACTION must not exceed 1');
  });
});
