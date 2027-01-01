import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { deviceTokens } from "../../drizzle/schema";
import { adminProcedure, protectedProcedure, publicProcedure, router } from "../_core/trpc";
import { writeAuditLog } from "../audit";
import { requireDb } from "../delivery-service";
import { readServiceAccount, readWebPushConfig } from "../fcm";
import { getMarketState, marketHistory, setMarketMode, setMarketOpen } from "../market-service";

const token = z.string().trim().min(20).max(4096);
const hashToken = (value: string) => createHash("sha256").update(value).digest("hex");

export const marketRouter = router({
  status: publicProcedure.query(() => getMarketState()),
  pushConfig: publicProcedure.query(() => readWebPushConfig()),
  registerDevice: protectedProcedure.input(z.object({ token })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    // A shared phone belongs to whoever logged in last.
    await db.insert(deviceTokens).values({ userId: ctx.user.id, token: input.token, tokenHash: hashToken(input.token) }).onDuplicateKeyUpdate({ set: { userId: ctx.user.id } });
    return { success: true };
  }),
  unregisterDevice: protectedProcedure.input(z.object({ token })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    await db.delete(deviceTokens).where(and(eq(deviceTokens.tokenHash, hashToken(input.token)), eq(deviceTokens.userId, ctx.user.id)));
    return { success: true };
  }),
  admin: router({
    overview: adminProcedure.query(async () => {
      const db = await requireDb();
      const [devices] = await db.select({ value: sql<number>`count(*)` }).from(deviceTokens);
      return {
        state: await getMarketState(),
        history: await marketHistory(),
        deviceCount: Number(devices?.value || 0),
        serverPushReady: Boolean(readServiceAccount()),
        webPushReady: Boolean(readWebPushConfig()),
      };
    }),
    setOpen: adminProcedure.input(z.object({ isOpen: z.boolean() })).mutation(async ({ ctx, input }) => {
      const state = await setMarketOpen(input.isOpen, ctx.user.id);
      await writeAuditLog({ actor: { id: ctx.user.id, role: ctx.user.role }, action: input.isOpen ? "market_turned_on" : "market_turned_off", details: {}, req: ctx.req as never });
      return state;
    }),
    setMode: adminProcedure.input(z.object({ mode: z.enum(["fixed", "always"]) })).mutation(async ({ ctx, input }) => {
      const state = await setMarketMode(input.mode, ctx.user.id);
      await writeAuditLog({ actor: { id: ctx.user.id, role: ctx.user.role }, action: "market_mode_changed", details: { mode: input.mode }, req: ctx.req as never });
      return state;
    }),
  }),
});
