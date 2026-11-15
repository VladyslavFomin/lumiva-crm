// src/crm-dictionaries/lead-intake.subscriber.ts
import { Injectable, Logger } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntitySubscriberInterface, InsertEvent } from 'typeorm';
import { Lead } from '../leads/lead.entity';
import { LeadIntakeService } from './lead-intake.service';
// используются только во время работы (через ModuleRef), поэтому циклические импорты файлов не мешают
import { NotificationsService } from '../notifications/notifications.service';
import { StaffUsersService } from '../staff/staff-users.service';
import { AutomationsService } from '../automations/automations.service';
import { TriggerEvent } from '../automations/automation.entity';

const AUTO = Symbol('leadIntakeAutoAssigned');
const AUTO_DONE = Symbol('leadIntakeAutoAssignedDone');

/** Лид только что назначен правилами приёма — уведомление уже отправит подписчик. */
export const isIntakeAutoAssigned = (lead: object | null | undefined): boolean => !!lead && !!(lead as any)[AUTO_DONE];

const TEXT: Record<string, { title: string; body: (name: string) => string }> = {
  ru: { title: 'Вам назначен лид', body: (n) => `«${n}» — назначен автоматически по правилам приёма лидов` },
  en: { title: 'New lead assigned to you', body: (n) => `“${n}” — assigned automatically by the lead intake rules` },
  tr: { title: 'Size yeni bir potansiyel müşteri atandı', body: (n) => `“${n}” — potansiyel müşteri kabul kurallarına göre otomatik atandı` },
};

/**
 * Правила приёма лидов (статус и ответственный по источнику) — при вставке, для всех мест создания.
 * Уведомление назначенному и событие «лид назначен» отправляются после вставки, вне её транзакции.
 */
@Injectable()
export class LeadIntakeSubscriber implements EntitySubscriberInterface<Lead> {
  private readonly logger = new Logger(LeadIntakeSubscriber.name);

  constructor(
    @InjectDataSource() dataSource: DataSource,
    private readonly intake: LeadIntakeService,
    private readonly moduleRef: ModuleRef,
  ) {
    dataSource.subscribers.push(this);
  }

  listenTo() {
    return Lead;
  }

  async beforeInsert(event: InsertEvent<Lead>): Promise<void> {
    const e = event.entity;
    if (!e?.tenantId) return;
    const hasAssignee = !!(e.assignedUserId || (Array.isArray(e.assignedUserIds) && e.assignedUserIds.length));
    const d = await this.intake.decide(event.manager, { tenantId: e.tenantId, source: e.source, status: e.status, hasAssignee });
    if (d.status) e.status = d.status;
    if (d.assignee) {
      e.assignedUserId = d.assignee.id;
      e.assignedUserIds = [d.assignee.id];
      e.assignedTo = d.assignee.fullName;
      e.assignedToList = [d.assignee.fullName];
      (e as any)[AUTO] = d.assignee.id;
    }
  }

  afterInsert(event: InsertEvent<Lead>): void {
    const e = event.entity;
    const uid = e ? (e as any)[AUTO] : null;
    if (!uid || !e?.id) return;
    delete (e as any)[AUTO];
    (e as any)[AUTO_DONE] = true;
    const lead = e;
    // после завершения вставки (и её транзакции): уведомления читают лид уже из базы
    setTimeout(() => void this.notify(lead, uid).catch((err) => this.logger.warn(`notify failed: ${err?.message || err}`)), 300);
  }

  private async notify(lead: Lead, userId: string): Promise<void> {
    const tenantId = lead.tenantId;
    const name = (lead.name || lead.email || lead.phone || '—').slice(0, 120);
    let lang = 'ru';
    try {
      const rows = await this.moduleRef.get(DataSource, { strict: false }).query(`SELECT "uiLanguage" FROM tenants WHERE id = $1`, [tenantId]);
      const l = String(rows?.[0]?.uiLanguage || 'ru').slice(0, 2);
      if (TEXT[l]) lang = l;
    } catch {
      /* по умолчанию ru */
    }
    try {
      // те же получатели и личная настройка «Новый лид на мне», что у ручного назначения (LeadsController)
      const staffUsers = this.moduleRef.get(StaffUsersService, { strict: false });
      const userIds = await staffUsers.resolveNotificationUserIdsForTenant(tenantId, [userId]);
      if (userIds.length) {
        const rows: Array<{ id: string; preferences: any }> = await this.moduleRef
          .get(DataSource, { strict: false })
          .query(`SELECT id, preferences FROM users WHERE id = ANY($1::uuid[])`, [userIds]);
        const allowed = rows.filter((u) => u.preferences?.notifications?.newLead !== false).map((u) => u.id);
        if (allowed.length) {
          const notifications = this.moduleRef.get(NotificationsService, { strict: false });
          await notifications.create(tenantId, allowed, TEXT[lang].title, TEXT[lang].body(name), {
            type: 'lead.assigned',
            auto: true,
            link: `/leads/${lead.id}`,
            leadId: lead.id,
          });
        }
      }
    } catch (err: any) {
      this.logger.warn(`in-app notification failed: ${err?.message || err}`);
    }
    try {
      const automations = this.moduleRef.get(AutomationsService, { strict: false });
      await automations.triggerAutomation(tenantId, TriggerEvent.LEAD_ASSIGNED, {
        entityType: 'lead',
        entityId: lead.id,
        lead,
        assignedUserIds: [userId],
        newAssignedUserIds: [userId],
        autoAssigned: true,
      });
    } catch (err: any) {
      this.logger.warn(`lead.assigned trigger failed: ${err?.message || err}`);
    }
  }
}
