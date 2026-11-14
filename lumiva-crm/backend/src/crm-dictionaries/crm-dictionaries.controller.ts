// src/crm-dictionaries/crm-dictionaries.controller.ts
import { BadRequestException, Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser, type CurrentUserPayload } from '../common/decorators/current-user.decorator';
import { RbacService } from '../rbac/rbac.service';
import { assertCanEditCompanySettings } from '../common/company-settings-access';
import { CrmDictionariesService, isCrmDictionary, type CrmDictionary } from './crm-dictionaries.service';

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
  list(@CurrentUser() u: CurrentUserPayload, @Param('dict') dict: string) {
    return this.svc.list(u.tenantId, dictOf(dict));
  }

  @Post(':dict')
  async create(@CurrentUser() u: CurrentUserPayload, @Param('dict') dict: string, @Body() body: any) {
    await assertCanEditCompanySettings(this.rbac, u);
    return this.svc.create(u.tenantId, dictOf(dict), body || {});
  }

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

  @Patch(':dict/:id')
  async update(@CurrentUser() u: CurrentUserPayload, @Param('dict') dict: string, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: any) {
    await assertCanEditCompanySettings(this.rbac, u);
    return this.svc.update(u.tenantId, dictOf(dict), id, body || {});
  }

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
