import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { CurrentUserPayload } from '../common/decorators/current-user.decorator';
import { RbacGuard } from '../rbac/rbac.guard';
import { RequirePermission } from '../rbac/require-permission.decorator';
import { HotelStockService, StockActor } from './hotel-stock.service';

/** Склад и закупки F&B: справочники, остатки, заказы поставщикам, документы, рецептуры, отчёты */
@Controller('hotels/stock')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequirePermission('hotels', 'read')
export class HotelStockController {
  constructor(private readonly stock: HotelStockService) {}

  private actor(u: CurrentUserPayload): StockActor {
    return { userId: String((u as any).userId ?? (u as any).id ?? (u as any).sub ?? '') || null, role: String(u.role || '') };
  }

  @Get('settings')
  settings(@CurrentUser() u: CurrentUserPayload) { return this.stock.settings(u.tenantId); }
  @Patch('settings')
  @RequirePermission('hotels', 'write')
  saveSettings(@CurrentUser() u: CurrentUserPayload, @Body() dto: any) { return this.stock.saveSettings(u.tenantId, dto || {}, this.actor(u)); }

  @Get('summary')
  summary(@CurrentUser() u: CurrentUserPayload) { return this.stock.summary(u.tenantId); }

  @Get('items')
  items(@CurrentUser() u: CurrentUserPayload) { return this.stock.listItems(u.tenantId); }
  @Post('items')
  @RequirePermission('hotels', 'write')
  createItem(@CurrentUser() u: CurrentUserPayload, @Body() dto: any) { return this.stock.saveItem(u.tenantId, dto || {}); }
  @Patch('items/:id')
  @RequirePermission('hotels', 'write')
  updateItem(@CurrentUser() u: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Body() dto: any) { return this.stock.saveItem(u.tenantId, dto || {}, id); }

  @Get('suppliers')
  suppliers(@CurrentUser() u: CurrentUserPayload) { return this.stock.listSuppliers(u.tenantId); }
  @Post('suppliers')
  @RequirePermission('hotels', 'write')
  createSupplier(@CurrentUser() u: CurrentUserPayload, @Body() dto: any) { return this.stock.saveSupplier(u.tenantId, dto || {}); }
  @Patch('suppliers/:id')
  @RequirePermission('hotels', 'write')
  updateSupplier(@CurrentUser() u: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Body() dto: any) { return this.stock.saveSupplier(u.tenantId, dto || {}, id); }

  @Get('warehouses')
  warehouses(@CurrentUser() u: CurrentUserPayload) { return this.stock.listWarehouses(u.tenantId); }
  @Post('warehouses')
  @RequirePermission('hotels', 'write')
  createWarehouse(@CurrentUser() u: CurrentUserPayload, @Body() dto: any) { return this.stock.saveWarehouse(u.tenantId, dto || {}); }
  @Patch('warehouses/:id')
  @RequirePermission('hotels', 'write')
  updateWarehouse(@CurrentUser() u: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Body() dto: any) { return this.stock.saveWarehouse(u.tenantId, dto || {}, id); }

  @Get('balances')
  balances(@CurrentUser() u: CurrentUserPayload, @Query() q: any) { return this.stock.listBalances(u.tenantId, { warehouseId: q.warehouseId, hotelId: q.hotelId, low: q.low === '1' || q.low === 'true' }); }
  @Post('balances/min')
  @RequirePermission('hotels', 'write')
  setMin(@CurrentUser() u: CurrentUserPayload, @Body() dto: any) { return this.stock.setMin(u.tenantId, dto || {}); }
  @Get('moves')
  moves(@CurrentUser() u: CurrentUserPayload, @Query() q: any) { return this.stock.listMoves(u.tenantId, { warehouseId: q.warehouseId, itemId: q.itemId, from: q.from, to: q.to, page: Number(q.page) || 1 }); }

  @Get('orders')
  orders(@CurrentUser() u: CurrentUserPayload, @Query() q: any) { return this.stock.listOrders(u.tenantId, { status: q.status, warehouseId: q.warehouseId }); }
  @Post('orders')
  @RequirePermission('hotels', 'write')
  createOrder(@CurrentUser() u: CurrentUserPayload, @Body() dto: any) { return this.stock.saveOrder(u.tenantId, dto || {}, this.actor(u)); }
  @Patch('orders/:id')
  @RequirePermission('hotels', 'write')
  updateOrder(@CurrentUser() u: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Body() dto: any) { return this.stock.saveOrder(u.tenantId, dto || {}, this.actor(u), id); }
  @Post('orders/:id/submit')
  @RequirePermission('hotels', 'write')
  submit(@CurrentUser() u: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string) { return this.stock.submitOrder(u.tenantId, id, this.actor(u)); }
  @Post('orders/:id/approve')
  @RequirePermission('hotels', 'write')
  approve(@CurrentUser() u: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string) { return this.stock.approveOrder(u.tenantId, id, this.actor(u)); }
  @Post('orders/:id/reject')
  @RequirePermission('hotels', 'write')
  reject(@CurrentUser() u: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Body() dto: { reason?: string }) { return this.stock.rejectOrder(u.tenantId, id, String(dto?.reason || ''), this.actor(u)); }
  @Post('orders/:id/cancel')
  @RequirePermission('hotels', 'write')
  cancelOrder(@CurrentUser() u: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string) { return this.stock.cancelOrder(u.tenantId, id); }
  @Post('orders/:id/receive')
  @RequirePermission('hotels', 'write')
  receive(@CurrentUser() u: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Body() dto: any) { return this.stock.receiveOrder(u.tenantId, id, dto || {}, this.actor(u)); }

  @Get('docs')
  docs(@CurrentUser() u: CurrentUserPayload, @Query() q: any) { return this.stock.listDocs(u.tenantId, { type: q.type, warehouseId: q.warehouseId, status: q.status }); }
  @Get('docs/:id')
  doc(@CurrentUser() u: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string) { return this.stock.getDoc(u.tenantId, id); }
  @Post('docs')
  @RequirePermission('hotels', 'write')
  createDoc(@CurrentUser() u: CurrentUserPayload, @Body() dto: any) { return this.stock.saveDoc(u.tenantId, dto || {}, this.actor(u)); }
  @Post('docs/count-sheet')
  @RequirePermission('hotels', 'write')
  countSheet(@CurrentUser() u: CurrentUserPayload, @Body() dto: { warehouseId?: string }) { return this.stock.countSheet(u.tenantId, String(dto?.warehouseId || ''), this.actor(u)); }
  @Patch('docs/:id')
  @RequirePermission('hotels', 'write')
  updateDoc(@CurrentUser() u: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Body() dto: any) { return this.stock.saveDoc(u.tenantId, dto || {}, this.actor(u), id); }
  @Post('docs/:id/post')
  @RequirePermission('hotels', 'write')
  postDoc(@CurrentUser() u: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string) { return this.stock.postDoc(u.tenantId, id, this.actor(u)); }
  @Post('docs/:id/cancel')
  @RequirePermission('hotels', 'write')
  cancelDoc(@CurrentUser() u: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string) { return this.stock.cancelDoc(u.tenantId, id); }

  @Get('recipes')
  recipes(@CurrentUser() u: CurrentUserPayload, @Query('hotelId') hotelId: string) { return this.stock.listRecipes(u.tenantId, String(hotelId || '')); }
  @Put('recipes/:extraServiceId')
  @RequirePermission('hotels', 'write')
  saveRecipe(@CurrentUser() u: CurrentUserPayload, @Param('extraServiceId', new ParseUUIDPipe()) id: string, @Body() dto: any) { return this.stock.saveRecipe(u.tenantId, id, dto || {}); }

  @Get('reports/food-cost')
  foodCost(@CurrentUser() u: CurrentUserPayload, @Query() q: any) { return this.stock.foodCost(u.tenantId, { hotelId: q.hotelId, from: q.from, to: q.to }); }
  @Get('reports/ai-cost')
  aiCost(@CurrentUser() u: CurrentUserPayload, @Query() q: any) { return this.stock.aiCost(u.tenantId, { hotelId: q.hotelId, from: q.from, to: q.to }); }
}
