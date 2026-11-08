import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { HotelToService } from './hotel-to.service';

/** Брони ТО: Sejour — раз в 5 минут; письма ТО из почты CRM — раз в 10 минут; ночью — чистка исходников с паспортами */
@Injectable()
export class HotelToScheduler {
  private readonly log = new Logger(HotelToScheduler.name);
  private busy = { pull: false, mail: false, purge: false };

  constructor(private readonly to: HotelToService) {}

  private async once(key: keyof HotelToScheduler['busy'], fn: () => Promise<unknown>) {
    if (this.busy[key] || process.env.HOTEL_TO_SCHEDULER === 'off') return;
    this.busy[key] = true;
    try {
      await fn();
    } catch (e) {
      this.log.warn(`${key}: ${(e as Error).message}`);
    } finally {
      this.busy[key] = false;
    }
  }

  @Cron('*/5 * * * *')
  pull() {
    return this.once('pull', () => this.to.pullAllDue());
  }

  @Cron('*/10 * * * *')
  mail() {
    return this.once('mail', () => this.to.scanMailboxes());
  }

  @Cron('17 3 * * *')
  purge() {
    return this.once('purge', async () => {
      await this.to.purgeRaw();
      await this.to.cleanupOld();
    });
  }
}
