// src/crm-dictionaries/lead-default-currency.subscriber.ts
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntitySubscriberInterface, InsertEvent } from 'typeorm';
import { Lead } from '../leads/lead.entity';

/**
 * Новый лид без валюты получает основную валюту компании (Настройки → Общие), а не 'TRY' из
 * DEFAULT колонки: лиды создаются из ~15 мест (формы, мессенджеры, Медиа, импорт), и почти никто
 * валюту не передаёт. Работает для всех вставок через репозиторий/EntityManager.
 */
@Injectable()
export class LeadDefaultCurrencySubscriber implements EntitySubscriberInterface<Lead> {
  constructor(@InjectDataSource() dataSource: DataSource) {
    dataSource.subscribers.push(this);
  }

  listenTo() {
    return Lead;
  }

  async beforeInsert(event: InsertEvent<Lead>): Promise<void> {
    const e = event.entity;
    if (!e || e.currency || !e.tenantId) return;
    try {
      const rows = await event.manager.query(`SELECT "primaryCurrency" FROM tenants WHERE id = $1`, [e.tenantId]);
      const cur = String(rows?.[0]?.primaryCurrency || 'EUR').trim().toUpperCase();
      e.currency = /^[A-Z]{3}$/.test(cur) ? cur : 'EUR';
    } catch {
      /* без валюты сработает DEFAULT колонки */
    }
  }
}
