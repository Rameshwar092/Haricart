import { trpc } from "@/lib/trpc";

/** Live market status: re-checked every 10 seconds and whenever the app comes back to the screen. */
export function useMarketStatus() {
  const query = trpc.market.status.useQuery(undefined, { refetchInterval: 10_000, refetchOnWindowFocus: true });
  // Treated as open until the first answer; the server still refuses orders when closed.
  return { state: query.data, isOpen: query.data?.isOpen ?? true };
}
