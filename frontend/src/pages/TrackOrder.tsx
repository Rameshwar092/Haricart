import { useAuth } from "@/_core/hooks/useAuth";
import { BrandMark } from "@/components/BrandMark";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { buildTrackingSteps, mapEmbedUrl, minutesAgo } from "@/lib/order-tracking";
import { ArrowLeft, Bike, Camera, Check, Clock, ExternalLink, KeyRound, MapPin, Navigation, XCircle } from "lucide-react";
import { Link, Redirect, useRoute } from "wouter";

function time(value: Date | string | null | undefined) {
  if (!value) return null;
  return new Date(value).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });
}

/** Blueprint "Tracking" screen: live map while the order is out for delivery + the order journey. */
export default function TrackOrder() {
  const [, params] = useRoute("/track/:orderId");
  const orderId = Number(params?.orderId);
  const { isAuthenticated, loading } = useAuth();
  const track = trpc.community.orders.track.useQuery({ orderId }, {
    enabled: isAuthenticated && Number.isInteger(orderId) && orderId > 0,
    retry: false,
    // Refresh every 10 seconds until the order is finished.
    refetchInterval: query => (query.state.data && (query.state.data.status === "delivered" || query.state.data.status === "cancelled") ? false : 10_000),
  });

  if (loading) return <p className="p-10 text-center text-muted-foreground">Loading…</p>;
  if (!isAuthenticated) return <Redirect to="/" />;

  const order = track.data;
  const steps = order ? buildTrackingSteps(order) : [];
  const outForDelivery = order?.status === "out_for_delivery";

  return <div className="min-h-screen bg-[#f7f4eb]">
    <header className="sticky top-0 z-30 border-b bg-card/95 backdrop-blur"><div className="container flex h-16 items-center justify-between"><Link href="/"><BrandMark compact /></Link><Link href="/orders"><Button variant="outline" size="sm" className="rounded-full"><ArrowLeft className="mr-1.5 h-4 w-4" />My orders</Button></Link></div></header>
    <main className="container max-w-2xl space-y-5 py-6">
      {track.isLoading && <p className="py-16 text-center text-muted-foreground">Loading your order…</p>}
      {track.error && <div className="rounded-[1.5rem] border border-dashed bg-card p-8 text-center"><p className="font-semibold">Order not found</p><p className="mt-1 text-sm text-muted-foreground">This order does not exist or belongs to another account.</p></div>}
      {order && <>
        <section>
          <p className="text-xs font-bold uppercase tracking-[.16em] text-primary">Track order</p>
          <h1 className="mt-1 font-editorial text-3xl font-semibold">{order.orderNumber}</h1>
          <p className="mt-1 text-sm text-muted-foreground">₹{Number(order.total).toFixed(2)}{Number(order.deliveryFee) > 0 ? ` (incl. ₹${Number(order.deliveryFee).toFixed(0)} delivery)` : " · Free delivery"} · {order.items.length} item{order.items.length === 1 ? "" : "s"}</p>
        </section>

        {order.deliveryOtp && <section className="flex items-center justify-between gap-4 rounded-[1.5rem] border-2 border-emerald-400 bg-emerald-50 p-5">
          <div><p className="flex items-center gap-1.5 text-sm font-semibold text-emerald-900"><KeyRound className="h-4 w-4" />Delivery code</p><p className="mt-1 text-xs text-emerald-900/80">Share this code with the delivery partner only when you receive your order. / ऑर्डर मिलने पर यह कोड डिलीवरी पार्टनर को बताएं।</p></div>
          <p className="shrink-0 rounded-2xl bg-white px-4 py-2 font-mono text-3xl font-bold tracking-[.3em] text-emerald-800" aria-label="Delivery code">{order.deliveryOtp}</p>
        </section>}
        {order.deliveryPhotoUrl && <a href={order.deliveryPhotoUrl} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-[1.5rem] border bg-card p-4 text-sm"><img src={order.deliveryPhotoUrl} alt="Delivery photo" className="h-16 w-16 rounded-xl object-cover" /><span><span className="flex items-center gap-1.5 font-semibold"><Camera className="h-4 w-4 text-primary" />Delivery photo</span><span className="text-xs text-muted-foreground">Taken by the delivery partner at your door.</span></span></a>}

        {order.status === "cancelled" ? <section className="flex gap-3 rounded-[1.5rem] border border-rose-200 bg-rose-50 p-5 text-rose-900"><XCircle className="h-6 w-6 shrink-0" /><div><p className="font-semibold">This order was cancelled</p>{order.cancelReason && <p className="mt-1 text-sm">{order.cancelReason}</p>}</div></section>
          : <section className="overflow-hidden rounded-[1.5rem] border bg-card">
            {outForDelivery && order.location ? <>
              <iframe title="Delivery partner location" src={mapEmbedUrl(order.location.latitude, order.location.longitude)} className="h-72 w-full border-0" loading="lazy" referrerPolicy="no-referrer" />
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                <span className="flex items-center gap-2"><span className="relative flex h-2.5 w-2.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" /><span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" /></span>Live · updated {minutesAgo(order.location.updatedAt) === 0 ? "just now" : `${minutesAgo(order.location.updatedAt)} min ago`}</span>
                <a href={`https://www.google.com/maps?q=${order.location.latitude},${order.location.longitude}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-primary">Open in Maps<ExternalLink className="h-3.5 w-3.5" /></a>
              </div>
            </> : <div className="grid h-40 place-items-center bg-[#eef4e5] px-6 text-center">
              <div>{order.status === "delivered" ? <Check className="mx-auto h-10 w-10 text-emerald-600" /> : outForDelivery ? <Navigation className="mx-auto h-9 w-9 animate-pulse text-primary" /> : <Clock className="mx-auto h-9 w-9 text-primary" />}
                <p className="mt-2 text-sm font-semibold">{order.status === "delivered" ? `Delivered at ${time(order.deliveredAt)}` : outForDelivery ? "Waiting for the delivery partner's live location…" : "The live map appears when your order is out for delivery."}</p></div>
            </div>}
            {order.partner && order.status !== "delivered" && <p className="flex items-center gap-2 border-t px-4 py-3 text-sm"><Bike className="h-4 w-4 text-primary" /><span><span className="font-semibold">{order.partner.name}</span> is your delivery partner</span></p>}
          </section>}

        <section className="rounded-[1.5rem] border bg-card p-5">
          <h2 className="font-semibold">Order journey</h2>
          <ol className="mt-4 space-y-0">{steps.map((step, index) => <li key={step.key} className="relative flex gap-3 pb-5 last:pb-0">
            {index < steps.length - 1 && <span className={`absolute left-[13px] top-7 h-[calc(100%-1.5rem)] w-0.5 ${step.done ? "bg-emerald-500" : "bg-muted"}`} aria-hidden="true" />}
            <span className={`relative z-10 grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-bold ${step.done ? "bg-emerald-500 text-white" : step.current ? "bg-amber-400 text-amber-950 ring-4 ring-amber-100" : "bg-muted text-muted-foreground"}`}>{step.done ? <Check className="h-4 w-4" /> : index + 1}</span>
            <div className="min-w-0 flex-1"><p className={`text-sm font-semibold ${step.done || step.current ? "" : "text-muted-foreground"}`}>{step.label}{step.current && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">Now</span>}</p><p className="text-xs text-muted-foreground">{step.detail}{step.at ? ` · ${time(step.at)}` : ""}</p></div>
          </li>)}</ol>
        </section>

        {order.deliveryAddress && <section className="flex gap-3 rounded-[1.5rem] border bg-card p-5 text-sm"><MapPin className="h-5 w-5 shrink-0 text-primary" /><div><p className="font-semibold">Delivering to</p><p className="mt-1 leading-6 text-muted-foreground">{order.deliveryAddress}</p></div></section>}
      </>}
    </main>
  </div>;
}