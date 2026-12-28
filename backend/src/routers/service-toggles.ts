import { eq } from "drizzle-orm";
import { z } from "zod";
import { DISABLED_SERVICES_SETTING_KEY, SERVICE_IDS, parseDisabledServices } from "@shared/services";
import { appSettings } from "../../drizzle/schema";
import { getDb } from "../db";
import { adminProcedure, publicProcedure, router } from "../_core/trpc";

export const serviceTogglesRouter = router({
  /** Public: the storefront needs this to know what to show. */
  disabled: publicProcedure.query(async () => {
    const db = await getDb();
    if (!db) return parseDisabledServices(null);
    const [row] = await db.select({ value: appSettings.settingValue }).from(appSettings).where(eq(appSettings.settingKey, DISABLED_SERVICES_SETTING_KEY)).limit(1);
    return parseDisabledServices(row?.value);
  }),
  /** Owner only: replaces the list of switched-off services. */
  setDisabled: adminProcedure.input(z.object({ disabled: z.array(z.enum(SERVICE_IDS)) })).mutation(async ({ ctx, input }) => {
    const db = await getDb();
    if (!db) throw new Error("Database unavailable");
    const value = JSON.stringify(parseDisabledServices(JSON.stringify(input.disabled)));
    await db.insert(appSettings).values({ settingKey: DISABLED_SERVICES_SETTING_KEY, settingValue: value, updatedByUserId: ctx.user.id }).onDuplicateKeyUpdate({ set: { settingValue: value, updatedByUserId: ctx.user.id } });
    return { success: true };
  }),
});