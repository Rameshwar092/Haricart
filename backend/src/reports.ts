/**
 * Sales reports for the owner's Admin Panel (all shops) and the shopkeeper panel (own shop only).
 * Cancelled orders never count as sales. Days are counted in India time (the database stores UTC).
 */
import { and, desc, eq, gte, inArray, ne, sql } from "drizzle-orm";
import { orderItems, orders, shops, users } from "../drizzle/schema";
import type { getDb } from "./db";

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;

const IST_DAY = (column: unknown) => sql<string>`date_format(${column} + interval 330 minute, '%Y-%m-%d')`;

/** "2026-12-07" for each of the last N days, oldest first, in India time. */
export function lastNDays(days: number, now = new Date()): string[] {
  const istNow = new Date(now.getTime() + 330 * 60 * 1000);
  return Array.from({ length: days }, (_, index) => {
    const day = new Date(Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate() - (days - 1 - index)));
    return day.toISOString().slice(0, 10);
  });
}

/** Shop's share after HariCart's commission. Money is rounded to paise. */
export function settlementFor(goodsValue: number, commissionRatePercent: number) {
  const commission = Math.round(goodsValue * commissionRatePercent) / 100;
  return { goodsValue: Math.round(goodsValue * 100) / 100, commission, payout: Math.round((goodsValue - commission) * 100) / 100 };
}

export async function buildSalesReport(db: Db, options: { days: number; shopIds?: number[] }) {
  const since = new Date(Date.now() - options.days * 24 * 60 * 60 * 1000);
  const shopFilter = options.shopIds ? (options.shopIds.length ? inArray(orders.shopId, options.shopIds) : sql`false`) : undefined;
  const inPeriod = and(gte(orders.placedAt, since), shopFilter);
  const notCancelled = and(inPeriod, ne(orders.status, "cancelled"));

  const [totals] = await db.select({
    orders: sql<number>`count(*)`,
    sales: sql<number>`coalesce(sum(${orders.total}), 0)`,
    goods: sql<number>`coalesce(sum(${orders.subtotal}), 0)`,
    deliveryFees: sql<number>`coalesce(sum(${orders.deliveryFee}), 0)`,
    delivered: sql<number>`coalesce(sum(case when ${orders.status} = 'delivered' then 1 else 0 end), 0)`,
    customers: sql<number>`count(distinct ${orders.customerUserId})`,
  }).from(orders).where(notCancelled);
  const [cancelled] = await db.select({ count: sql<number>`count(*)` }).from(orders).where(and(inPeriod, eq(orders.status, "cancelled")));

  const dailyRows = await db.select({ day: IST_DAY(orders.placedAt), orders: sql<number>`count(*)`, sales: sql<number>`coalesce(sum(${orders.total}), 0)` })
    .from(orders).where(notCancelled).groupBy(IST_DAY(orders.placedAt));
  const daily = lastNDays(Math.min(options.days, 90)).map(day => {
    const row = dailyRows.find(item => item.day === day);
    return { day, orders: Number(row?.orders || 0), sales: Number(row?.sales || 0) };
  });

  const topProducts = (await db.select({ title: orderItems.title, quantity: sql<number>`coalesce(sum(${orderItems.quantity}), 0)`, sales: sql<number>`coalesce(sum(${orderItems.lineTotal}), 0)` })
    .from(orderItems).innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(and(notCancelled, ne(orderItems.itemStatus, "out_of_stock")))
    .groupBy(orderItems.title).orderBy(desc(sql`sum(${orderItems.lineTotal})`)).limit(10))
    .map(row => ({ title: row.title, quantity: Number(row.quantity), sales: Number(row.sales) }));

  const payments = (await db.select({
    method: orders.paymentMethod,
    orders: sql<number>`count(*)`,
    amount: sql<number>`coalesce(sum(${orders.total}), 0)`,
    paid: sql<number>`coalesce(sum(case when ${orders.paymentStatus} = 'paid' then ${orders.total} else 0 end), 0)`,
  }).from(orders).where(notCancelled).groupBy(orders.paymentMethod))
    .map(row => ({ method: row.method, orders: Number(row.orders), amount: Number(row.amount), paid: Number(row.paid), pending: Math.round((Number(row.amount) - Number(row.paid)) * 100) / 100 }));

  // Settlement: goods value of DELIVERED orders, minus the shop's commission rate.
  const shopRows = await db.select({ shopId: shops.id, name: shops.name, commissionRate: shops.commissionRate, goods: sql<number>`coalesce(sum(case when ${orders.status} = 'delivered' then ${orders.subtotal} else 0 end), 0)`, deliveredOrders: sql<number>`coalesce(sum(case when ${orders.status} = 'delivered' then 1 else 0 end), 0)` })
    .from(shops).leftJoin(orders, and(eq(orders.shopId, shops.id), gte(orders.placedAt, since)))
    .where(options.shopIds ? (options.shopIds.length ? inArray(shops.id, options.shopIds) : sql`false`) : undefined)
    .groupBy(shops.id, shops.name, shops.commissionRate);
  const settlement = shopRows.map(row => ({ shopId: row.shopId, name: row.name, commissionRate: Number(row.commissionRate), deliveredOrders: Number(row.deliveredOrders), ...settlementFor(Number(row.goods), Number(row.commissionRate)) }));

  const orderCount = Number(totals?.orders || 0);
  const sales = Number(totals?.sales || 0);
  return {
    days: options.days,
    totals: {
      orders: orderCount,
      sales: Math.round(sales * 100) / 100,
      goodsValue: Number(totals?.goods || 0),
      deliveryFees: Number(totals?.deliveryFees || 0),
      deliveredOrders: Number(totals?.delivered || 0),
      cancelledOrders: Number(cancelled?.count || 0),
      buyingCustomers: Number(totals?.customers || 0),
      averageOrderValue: orderCount ? Math.round((sales / orderCount) * 100) / 100 : 0,
    },
    daily,
    topProducts,
    payments,
    settlement,
  };
}

/** Numbers for the four dashboard tiles (all time). */
export async function buildDashboardTiles(db: Db) {
  const [orderStats] = await db.select({ orders: sql<number>`count(*)`, sales: sql<number>`coalesce(sum(${orders.total}), 0)` }).from(orders).where(ne(orders.status, "cancelled"));
  const [customerStats] = await db.select({ count: sql<number>`count(*)` }).from(users).where(eq(users.role, "customer"));
  const [shopStats] = await db.select({ count: sql<number>`count(*)` }).from(shops).where(eq(shops.status, "active"));
  return { totalOrders: Number(orderStats?.orders || 0), totalSales: Number(orderStats?.sales || 0), customers: Number(customerStats?.count || 0), activeShops: Number(shopStats?.count || 0) };
}