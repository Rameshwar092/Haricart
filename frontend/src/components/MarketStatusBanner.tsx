import { Button } from "@/components/ui/button";
import { getPushToken, isPushSupported, PUSH_TOKEN_STORAGE_KEY } from "@/lib/push";
import { trpc } from "@/lib/trpc";
import { useMarketStatus } from "@/lib/use-market-status";
import { formatNextOpening, MARKET_HOURS_LABEL } from "@shared/market-schedule";
import { Bell } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

export function MarketStatusBanner({ canReceiveAlerts, onOrderNow }: { canReceiveAlerts: boolean; onOrderNow: () => void }) {
  const { state, isOpen } = useMarketStatus();
  const pushConfig = trpc.market.pushConfig.useQuery(undefined, { staleTime: Infinity, enabled: canReceiveAlerts });
  const { mutateAsync: register } = trpc.market.registerDevice.useMutation();
  const [permission, setPermission] = useState(() => (isPushSupported() ? Notification.permission : "unsupported"));
  const [enabling, setEnabling] = useState(false);

  const saveToken = useCallback(async () => {
    if (!pushConfig.data) return;
    const token = await getPushToken(pushConfig.data);
    await register({ token });
    localStorage.setItem(PUSH_TOKEN_STORAGE_KEY, token);
  }, [pushConfig.data, register]);

  // Already allowed earlier: refresh the saved token quietly (tokens can change).
  useEffect(() => {
    if (canReceiveAlerts && permission === "granted") saveToken().catch(error => console.warn("[Push]", error));
  }, [canReceiveAlerts, permission, saveToken]);

  const enableAlerts = async () => {
    setEnabling(true);
    try {
      const answer = await Notification.requestPermission();
      setPermission(answer);
      if (answer === "granted") { await saveToken(); toast.success("Market alerts are on."); }
    } catch (error) {
      console.warn("[Push]", error);
      toast.error("Could not turn on alerts. Please try again.");
    } finally {
      setEnabling(false);
    }
  };

  if (!state) return null;
  const detail = isOpen
    ? (state.mode === "always" ? "Open 24 hours, all 7 days." : `Delivery timing: ${MARKET_HOURS_LABEL}.`)
    : `New orders are paused. ${formatNextOpening(state.nextOpenAt)}.`.replace("..", ".");

  return <div role="status" className={`mx-auto mt-3 flex w-[calc(100%-2rem)] max-w-6xl flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 ${isOpen ? "border-emerald-300 bg-emerald-50 text-emerald-950" : "border-red-300 bg-red-50 text-red-950"}`}>
    <div className="flex items-center gap-3">
      <span className={`h-3 w-3 shrink-0 rounded-full ${isOpen ? "bg-emerald-600" : "bg-red-600"}`} />
      <div><p className="text-sm font-black tracking-wide">{isOpen ? "MARKET OPEN" : "MARKET CLOSED"}</p><p className="text-xs">{detail}</p></div>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      {canReceiveAlerts && pushConfig.data && permission === "default" && <Button variant="outline" size="sm" className="rounded-full" disabled={enabling} onClick={enableAlerts}><Bell className="mr-1.5 h-4 w-4" />Get market alerts</Button>}
      <Button size="sm" className="rounded-full" disabled={!isOpen} onClick={onOrderNow}>Order Now</Button>
    </div>
  </div>;
}
