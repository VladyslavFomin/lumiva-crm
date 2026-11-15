// src/crm-dictionaries/crm-dictionaries.controller.ts
import { AuditSettings } from '../audit-log/audit-settings.decorator';
import { BadRequestException, Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser, type CurrentUserPayload } from '../common/decorators/current-user.decorator';
import { RbacService } from '../rbac/rbac.service';
import { assertCanEditCompanySettings } from '../common/company-settings-access';
import { CrmDictionariesService, isCrmDictionary, type CrmDictionary } from './crm-dictionaries.service';
import { BUILT_IN_LEAD_SOURCES } from './lead-sources';
import { LeadIntakeService } from './lead-intake.service';

const SOURCE_ALIASES = new Map(BUILT_IN_LEAD_SOURCES.map((s) => [s.key, s.aliases]));

/** Приём новых лидов: статус и ответственный по источнику. Читают все (карточка показывает правило), меняет — владелец / право. */
@Controller('lead-intake')
@UseGuards(JwtAuthGuard)
export class LeadIntakeController {
  constructor(private readonly svc: LeadIntakeService, private readonly rbac: RbacService) {}

  @Get()
  get(@CurrentUser() u: CurrentUserPayload) {
    return this.svc.getConfig(u.tenantId);
  }

  @AuditSettings('lead_intake')
  @Put()
  async put(@CurrentUser() u: CurrentUserPayload, @Body() body: Record<string, unknown>) {
    await assertCanEditCompanySettings(this.rbac, u);
    return this.svc.saveConfig(u.tenantId, body || {});
  }
}

const dictOf = (d: string): CrmDictionary => {
  if (!isCrmDictionary(d)) throw new BadRequestException('Unknown dictionary');
  return d;
};

/** Правила обязательности. Читают все сотрудники (карточка должна знать, что спросить), меняет — владелец / право. */
@Controller('crm-rules')
@UseGuards(JwtAuthGuard)
export class CrmRulesController {
  constructor(private readonly svc: CrmDictionariesService, private readonly rbac: RbacService) {}

  @Get()
  get(@CurrentUser() u: CurrentUserPayload) {
    return this.svc.getRules(u.tenantId);
  }

  @AuditSettings('crm_rules')
  @Put()
  async put(@CurrentUser() u: CurrentUserPayload, @Body() body: Record<string, unknown>) {
    await assertCanEditCompanySettings(this.rbac, u);
    return this.svc.saveRules(u.tenantId, body || {});
  }
}

/** Справочники компании: читают все сотрудники, меняет владелец или сотрудник с правом company_settings. */
@Controller('crm-dictionaries')
@UseGuards(JwtAuthGuard)
export class CrmDictionariesController {
  constructor(private readonly svc: CrmDictionariesService, private readonly rbac: RbacService) {}

  @Get(':dict')
  async list(@CurrentUser() u: CurrentUserPayload, @Param('dict') dict: string) {
    const d = dictOf(dict);
    const items = await this.svc.list(u.tenantId, d);
    // источникам — варианты написания в leads.source, чтобы интерфейс сводил старые значения к каналу
    if (d === 'lead_source') return items.map((i) => ({ ...i, aliases: i.isBuiltIn ? SOURCE_ALIASES.get(i.key) ?? [] : [] }));
    return items;
  }

  @AuditSettings(':dict')
  @Post(':dict')
  async create(@CurrentUser() u: CurrentUserPayload, @Param('dict') dict: string, @Body() body: any) {
    await assertCanEditCompanySettings(this.rbac, u);
    return this.svc.create(u.tenantId, dictOf(dict), body || {});
  }

  @AuditSettings(':dict')
  @Patch(':dict/reorder')
  async reorder(@CurrentUser() u: CurrentUserPayload, @Param('dict') dict: string, @Body() body: { orderedIds?: string[] }) {
    await assertCanEditCompanySettings(this.rbac, u);
    return this.svc.reorder(u.tenantId, dictOf(dict), body?.orderedIds || []);
  }

  @Get(':dict/:id/usage')
  async usage(@CurrentUser() u: CurrentUserPayload, @Param('dict') dict: string, @Param('id', new ParseUUIDPipe()) id: string) {
    await assertCanEditCompanySettings(this.rbac, u);
    return this.svc.usage(u.tenantId, dictOf(dict), id);
  }

  @AuditSettings(':dict')
  @Patch(':dict/:id')
  async update(@CurrentUser() u: CurrentUserPayload, @Param('dict') dict: string, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: any) {
    await assertCanEditCompanySettings(this.rbac, u);
    return this.svc.update(u.tenantId, dictOf(dict), id, body || {});
  }

  @AuditSettings(':dict')
  @Delete(':dict/:id')
  async remove(
    @CurrentUser() u: CurrentUserPayload,
    @Param('dict') dict: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('moveTo') moveTo?: string,
  ) {
    await assertCanEditCompanySettings(this.rbac, u);
    return this.svc.remove(u.tenantId, dictOf(dict), id, moveTo || undefined);
  }
}
