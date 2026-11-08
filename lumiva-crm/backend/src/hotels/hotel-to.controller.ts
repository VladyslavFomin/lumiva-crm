import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { CurrentUserPayload } from '../common/decorators/current-user.decorator';
import { RbacGuard } from '../rbac/rbac.guard';
import { RequirePermission } from '../rbac/require-permission.decorator';
import { HotelToService } from './hotel-to.service';

const parseJson = (v: unknown) => {
  if (!v) return undefined;
  if (typeof v === 'object') return v as any;
  try {
    return JSON.parse(String(v));
  } catch {
    return undefined;
  }
};

/** Брони туроператоров: подключения (Sejour / Excel / письма), сопоставление кодов, «Входящие», ответ ТО */
@Controller('hotels/tour-operators')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequirePermission('hotels', 'read')
export class HotelToController {
  constructor(private readonly to: HotelToService) {}

  private actor(user: CurrentUserPayload) {
    return String((user as any).userId ?? (user as any).id ?? (user as any).sub ?? '') || null;
  }

  @Get('counters')
  counters(@CurrentUser() user: CurrentUserPayload) {
    return this.to.counters(user.tenantId);
  }

  @Get('connections')
  connections(@CurrentUser() user: CurrentUserPayload, @Query('hotelId') hotelId?: string) {
    return this.to.listConnections(user.tenantId, hotelId || undefined);
  }

  @Post('connections')
  @RequirePermission('hotels_manage_pricing', 'write')
  create(@CurrentUser() user: CurrentUserPayload, @Body() dto: any) {
    return this.to.createConnection(user.tenantId, dto || {});
  }

  @Patch('connections/:id')
  @RequirePermission('hotels_manage_pricing', 'write')
  update(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Body() dto: any) {
    return this.to.updateConnection(user.tenantId, id, dto || {});
  }

  @Delete('connections/:id')
  @RequirePermission('hotels_manage_pricing', 'write')
  remove(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.to.removeConnection(user.tenantId, id);
  }

  @Post('connections/:id/test')
  @RequirePermission('hotels_manage_pricing', 'write')
  test(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.to.testConnection(user.tenantId, id);
  }

  @Post('connections/:id/pull')
  @RequirePermission('hotels_manage_reservations', 'write')
  pull(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.to.pull(user.tenantId, id, this.actor(user));
  }

  @Post('connections/:id/sheet/preview')
  @RequirePermission('hotels_manage_reservations', 'write')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 15 * 1024 * 1024 } }))
  previewSheet(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @UploadedFile() file: any, @Body() body: any) {
    return this.to.previewSheet(user.tenantId, id, file, parseJson(body?.columns));
  }

  @Post('connections/:id/sheet/import')
  @RequirePermission('hotels_manage_reservations', 'write')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 15 * 1024 * 1024 } }))
  importSheet(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @UploadedFile() file: any, @Body() body: any) {
    return this.to.importSheet(user.tenantId, id, file, { columns: parseJson(body?.columns), detectMissing: body?.detectMissing !== 'false' && body?.detectMissing !== false }, this.actor(user));
  }

  @Post('connections/:id/mail')
  @RequirePermission('hotels_manage_reservations', 'write')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  mail(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @UploadedFile() file: any, @Body() body: any) {
    return this.to.parseMail(user.tenantId, id, { text: body?.text, subject: body?.subject, from: body?.from, file: file || null }, this.actor(user));
  }

  @Get('connections/:id/mappings')
  mappings(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.to.listMappings(user.tenantId, id);
  }

  @Patch('mappings/:id')
  @RequirePermission('hotels_manage_reservations', 'write')
  saveMapping(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Body() dto: any) {
    return this.to.saveMapping(user.tenantId, id, dto || {});
  }

  @Get('inbox')
  inbox(@CurrentUser() user: CurrentUserPayload, @Query() q: any) {
    return this.to.listInbox(user.tenantId, { hotelId: q.hotelId, connectionId: q.connectionId, state: q.state, search: q.search, page: Number(q.page) || 1 });
  }

  @Get('inbox/:id')
  inboxItem(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.to.inboxItem(user.tenantId, id);
  }

  @Post('inbox/accept-many')
  @RequirePermission('hotels_manage_reservations', 'write')
  acceptMany(@CurrentUser() user: CurrentUserPayload, @Body() dto: { ids?: string[] }) {
    return this.to.acceptMany(user.tenantId, Array.isArray(dto?.ids) ? dto.ids : [], this.actor(user));
  }

  @Post('inbox/:id/accept')
  @RequirePermission('hotels_manage_reservations', 'write')
  accept(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Body() dto: { force?: boolean }) {
    return this.to.accept(user.tenantId, id, this.actor(user), dto?.force === true);
  }

  @Post('inbox/:id/link')
  @RequirePermission('hotels_manage_reservations', 'write')
  link(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Body() dto: { reservationId?: string }) {
    return this.to.linkTo(user.tenantId, id, String(dto?.reservationId || ''), this.actor(user));
  }

  @Post('inbox/:id/ignore')
  @RequirePermission('hotels_manage_reservations', 'write')
  ignore(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.to.ignore(user.tenantId, id, this.actor(user));
  }

  @Post('inbox/:id/retry')
  @RequirePermission('hotels_manage_reservations', 'write')
  retry(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.to.retry(user.tenantId, id, this.actor(user));
  }

  @Get('reservations/:id')
  reservation(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.to.reservationInfo(user.tenantId, id);
  }

  @Post('reservations/:id/confirm')
  @RequirePermission('hotels_manage_reservations', 'write')
  confirm(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Body() dto: { answer?: string; note?: string; reasonId?: string }) {
    return this.to.confirmToOperator(user.tenantId, id, { answer: dto?.answer === 'refuse' ? 'refuse' : 'confirm', note: dto?.note || null, reasonId: dto?.reasonId || null }, this.actor(user));
  }
}
