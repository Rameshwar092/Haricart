import { serviceTogglesRouter } from "./routers/service-toggles";
import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, router } from "./_core/trpc";
import { commerceRouter } from "./routers/commerce";
import { adminRouter } from "./routers/admin";
import { communityRouter } from "./routers/community";
import { deliveryRouter } from "./routers/delivery";
import { riderRouter } from "./routers/rider";
import { kycRouter } from "./routers/kyc";
import { marketRouter } from "./routers/market";

export const appRouter = router({
    // if you need to use socket.io, read and register route in server/_core/index.ts, all api should start with '/api/' so that the gateway can route correctly
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return {
        success: true,
      } as const;
    }),
  }),
  commerce: commerceRouter,
  community: communityRouter,
  admin: adminRouter,
  serviceToggles: serviceTogglesRouter,
  delivery: deliveryRouter,
  rider: riderRouter,
  kyc: kycRouter,
  market: marketRouter,

  // TODO: add feature routers here, e.g.
  // todo: router({
  //   list: protectedProcedure.query(({ ctx }) =>
  //     db.getUserTodos(ctx.user.id)
  //   ),
  // }),
});

export type AppRouter = typeof appRouter;