import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { CurrentUserPayload } from '../common/decorators/current-user.decorator';
import { RbacGuard } from '../rbac/rbac.guard';
import { RequirePermission } from '../rbac/require-permission.decorator';
import { HotelSiteAdminService } from './hotel-site-admin.service';
import { HotelSiteDemoService } from './hotel-site-demo.service';
import { HotelSiteRequestsService } from './hotel-site-requests.service';

const actor = (u: CurrentUserPayload) => (u.userId ?? (u as any).id ?? (u as any).sub ?? null) as string | null;

/** CRM → Отели → Сайт: ключ доступа, тексты, каталог, заявки. Ключами управляют те, кто управляет ценами. */
@Controller('hotels/website')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequirePermission('hotels', 'read')
export class HotelSiteAdminController {
  constructor(
    private readonly admin: HotelSiteAdminService,
    private readonly requests: HotelSiteRequestsService,
    private readonly demo: HotelSiteDemoService,
  ) {}

  @Get('keys')
  @RequirePermission('hotels_manage_pricing', 'write')
  keys(@CurrentUser() user: CurrentUserPayload, @Query('hotelId', new ParseUUIDPipe()) hotelId: string) {
    return this.admin.listKeys(user.tenantId, hotelId);
  }

  @Post('keys')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @RequirePermission('hotels_manage_pricing', 'write')
  createKey(@CurrentUser() user: CurrentUserPayload, @Body() dto: any) {
    return this.admin.createKey(user.tenantId, dto, actor(user));
  }

  @Patch('keys/:id')
  @RequirePermission('hotels_manage_pricing', 'write')
  updateKey(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Body() dto: any) {
    return this.admin.updateKey(user.tenantId, id, dto, actor(user));
  }

  @Post('keys/:id/rotate')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @RequirePermission('hotels_manage_pricing', 'write')
  rotateKey(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Body() dto: any) {
    return this.admin.rotateKey(user.tenantId, id, dto, actor(user));
  }

  @Delete('keys/:id')
  @RequirePermission('hotels_manage_pricing', 'write')
  revokeKey(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.admin.revokeKey(user.tenantId, id, actor(user));
  }

  @Get('settings')
  settings(@CurrentUser() user: CurrentUserPayload, @Query('hotelId', new ParseUUIDPipe()) hotelId: string) {
    return this.admin.getSettings(user.tenantId, hotelId);
  }

  @Put('settings')
  @RequirePermission('hotels_manage_pricing', 'write')
  saveSettings(@CurrentUser() user: CurrentUserPayload, @Query('hotelId', new ParseUUIDPipe()) hotelId: string, @Body() dto: any) {
    return this.admin.saveSettings(user.tenantId, hotelId, dto);
  }

  @Get('items')
  items(@CurrentUser() user: CurrentUserPayload, @Query('hotelId', new ParseUUIDPipe()) hotelId: string) {
    return this.admin.listItems(user.tenantId, hotelId);
  }

  @Post('items')
  @RequirePermission('hotels_manage_pricing', 'write')
  createItem(@CurrentUser() user: CurrentUserPayload, @Body() dto: any) {
    return this.admin.saveItem(user.tenantId, dto || {});
  }

  @Patch('items/:id')
  @RequirePermission('hotels_manage_pricing', 'write')
  updateItem(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Body() dto: any) {
    return this.admin.saveItem(user.tenantId, dto || {}, id);
  }

  @Delete('items/:id')
  @RequirePermission('hotels_manage_pricing', 'write')
  removeItem(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.admin.removeItem(user.tenantId, id);
  }

  @Get('rooms')
  rooms(@CurrentUser() user: CurrentUserPayload, @Query('hotelId', new ParseUUIDPipe()) hotelId: string) {
    return this.admin.listRooms(user.tenantId, hotelId);
  }

  @Patch('rooms/:id')
  @RequirePermission('hotels_manage_pricing', 'write')
  saveRoom(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Body() dto: any) {
    return this.admin.saveRoom(user.tenantId, id, dto || {});
  }

  @Get('requests')
  listRequests(@CurrentUser() user: CurrentUserPayload, @Query() q: any) {
    return this.requests.list(user.tenantId, q);
  }

  @Patch('requests/:id')
  @RequirePermission('hotels_manage_reservations', 'write')
  updateRequest(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Body() dto: any) {
    return this.requests.update(user.tenantId, id, dto || {}, actor(user));
  }

  /** Заполнить отель примером Lumiva Resort: только то, чего ещё нет */
  @Post('demo')
  @HttpCode(200)
  @RequirePermission('hotels_manage_pricing', 'write')
  fillDemo(@CurrentUser() user: CurrentUserPayload, @Query('hotelId', new ParseUUIDPipe()) hotelId: string) {
    return this.demo.fill(user.tenantId, hotelId);
  }
}
