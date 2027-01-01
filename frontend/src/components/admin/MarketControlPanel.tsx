import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { formatNextOpening, MARKET_HOURS_LABEL } from "@shared/market-schedule";
import { toast } from "sonner";

const when = (value: Date | number) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(value));

export function MarketControlPanel() {
  const utils = trpc.useUtils();
  const overview = trpc.market.admin.overview.useQuery(undefined, { refetchInterval: 10_000 });
  const done = (message: string) => { void utils.market.invalidate(); toast.success(message); };
  const setOpen = trpc.market.admin.setOpen.useMutation({ onSuccess: state => done(state.isOpen ? "Market is ON" : "Market is OFF"), onError: error => toast.error(error.message) });
  const setMode = trpc.market.admin.setMode.useMutation({ onSuccess: () => done("Operating mode saved"), onError: error => toast.error(error.message) });
  const data = overview.data;
  const busy = !data || setOpen.isPending || setMode.isPending;
  const state = data?.state;

  return <div className="my-6 rounded-[1.5rem] border bg-card p-6">
    <p className="text-xs font-bold uppercase tracking-[.16em] text-primary">Market timing</p>
    <h2 className="mt-1 text-2xl font-semibold">{!state ? "Loading…" : state.isOpen ? "🟢 Market is OPEN" : "🔴 Market is CLOSED"}</h2>
    {state && <p className="mt-1 text-sm text-muted-foreground">
      {state.manual ? "Set by you" : "Following the schedule"}
      {state.manual && state.nextChangeAt ? ` until ${when(state.nextChangeAt)}` : ""}
      {!state.isOpen ? ` · ${formatNextOpening(state.nextOpenAt)}` : ""}
    </p>}
    <div className="mt-4 grid gap-3 sm:grid-cols-2">
      <Button className="h-12 rounded-full bg-emerald-600 font-bold text-white hover:bg-emerald-700" disabled={busy || state?.isOpen} onClick={() => setOpen.mutate({ isOpen: true })}>🟢 MARKET ON</Button>
      <Button className="h-12 rounded-full bg-red-600 font-bold text-white hover:bg-red-700" disabled={busy || state?.isOpen === false} onClick={() => setOpen.mutate({ isOpen: false })}>🔴 MARKET OFF</Button>
    </div>
    <p className="mt-2 text-xs text-muted-foreground">Customers are notified on every change. Existing orders are not affected.</p>

    <fieldset className="mt-5 grid gap-2 text-sm" disabled={busy}>
      <legend className="mb-1 font-semibold">Operating mode</legend>
      <label className="flex items-center gap-2"><input type="radio" name="market-mode" checked={state?.mode === "fixed"} onChange={() => setMode.mutate({ mode: "fixed" })} />Fixed hours: {MARKET_HOURS_LABEL} IST, all 7 days</label>
      <label className="flex items-center gap-2"><input type="radio" name="market-mode" checked={state?.mode === "always"} onChange={() => setMode.mutate({ mode: "always" })} />24×7</label>
    </fieldset>

    {data && !(data.serverPushReady && data.webPushReady) && <p className="mt-4 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">Push notifications are not set up yet: {[!data.serverPushReady && "server key (FIREBASE_SERVICE_ACCOUNT)", !data.webPushReady && "web app settings (FIREBASE_*)"].filter(Boolean).join(" and ")} missing. In-app notifications still work.</p>}

    <h3 className="mt-5 text-sm font-semibold">Notification history <span className="font-normal text-muted-foreground">· {data?.deviceCount ?? 0} devices allow alerts</span></h3>
    <div className="mt-2 max-h-64 space-y-2 overflow-y-auto">
      {data?.history.map(item => <div key={item.id} className="rounded-xl bg-muted/60 p-3 text-xs">
        <p className="font-semibold">{item.title}</p>
        <p className="text-muted-foreground">{when(item.createdAt)} · {item.trigger === "manual" ? "by admin" : "automatic"} · {item.status.replace("_", " ")} · {item.recipientCount} customers · {item.sentCount}/{item.deviceCount} pushed</p>
        {item.error && <p className="text-rose-700">{item.error}</p>}
      </div>)}
      {data && !data.history.length && <p className="text-xs text-muted-foreground">No notifications sent yet.</p>}
    </div>
  </div>;
}
