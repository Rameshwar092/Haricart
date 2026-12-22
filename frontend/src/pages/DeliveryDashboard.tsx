import { useAuth } from "@/_core/hooks/useAuth";
import { BrandMark } from "@/components/BrandMark";
import { NotificationBell } from "@/components/NotificationBell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { trpc } from "@/lib/trpc";
import { usePhoneOtp } from "@/lib/use-phone-otp";
import { LegalLinks } from "@/pages/LegalPage";
import { OTP_RESEND_COOLDOWN_SECONDS } from "@/lib/otp-resend";
import { DELIVERY_STATUS_LABEL, DELIVERY_STATUSES, NEXT_DELIVERY_ACTION_LABEL, nextDeliveryStatus, type DeliveryStatus } from "@shared/delivery-flow";
import { RiderLogo } from "@/components/RiderLogo";
import { preparePhoto } from "@/lib/photo-upload";
import { formatDistance } from "@shared/geo";
import { Camera, CheckCircle2, Clock, Headphones, History, IndianRupee, KeyRound, LocateFixed, LogOut, MapPin, Navigation, Package, Phone, Power, RefreshCcw, ShieldAlert, Timer, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Link } from "wouter";

const REFRESH_MS = 10_000;

function time(value: Date | string | null | undefined) {
  if (!value) return null;
  return new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function paymentText(method: string, status: string) {
  const label = method === "cash_on_delivery" ? "Cash on Delivery" : method === "upi_qr" ? "UPI" : method === "pay_after_delivery" ? "Pay after delivery" : "Paid online";
  return `${label} · ${status === "paid" ? "Paid" : status === "refunded" ? "Refunded" : status === "failed" ? "Failed" : "Not paid yet"}`;
}

function Shell({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return <div className="min-h-screen bg-[#f3f8f4]">
    <header className="sticky top-0 z-30 border-b bg-card"><div className="container flex h-16 items-center justify-between gap-2"><div className="flex items-center gap-2"><BrandMark compact /><span className="rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-emerald-800">Delivery Partner</span></div>{right}</div></header>
    <main className="container max-w-3xl py-6">{children}</main>
  </div>;
}

/** Phone + OTP login for delivery boys. The server lets in only active delivery boys the owner added. */
function DeliveryLogin() {
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const { request, confirm, simulated } = usePhoneOtp({
    purpose: "delivery",
    onSent: isSimulated => { setSent(true); setCooldown(OTP_RESEND_COOLDOWN_SECONDS); setError(null); toast.success(isSimulated ? "Test mode: enter 1234." : "OTP sent to your mobile number."); },
    onVerified: () => toast.success("Logged in"),
  });
  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => setCooldown(seconds => Math.max(0, seconds - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);
  useEffect(() => { if (request.error) setError(request.error.message); }, [request.error]);
  useEffect(() => { if (confirm.error) setError(confirm.error.message); }, [confirm.error]);

  return <Shell>
    <div className="mx-auto mt-6 max-w-sm rounded-[1.5rem] border bg-card p-6">
      <RiderLogo size={60} />
      <h1 className="mt-4 font-editorial text-3xl font-semibold">Rider Login</h1>
      <p className="text-sm font-medium text-emerald-800">डिलीवरी पार्टनर लॉगिन</p>
      <p className="mt-2 text-sm text-muted-foreground">Only riders approved by the HariCart owner can log in. New rider? Ask the owner for your registration link.</p>
      <form className="mt-5 space-y-3" onSubmit={event => { event.preventDefault(); setError(null); if (!sent) request.mutate(phone); else confirm.mutate({ phone, code }); }}>
        <Input value={phone} onChange={event => { setPhone(event.target.value); setSent(false); setCode(""); }} placeholder="Mobile number" inputMode="tel" aria-label="Mobile number" required />
        {sent && <Input value={code} onChange={event => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} placeholder={simulated ? "Enter 1234" : "6-digit OTP"} inputMode="numeric" aria-label="OTP code" autoFocus required />}
        {error && <p role="alert" className="flex gap-2 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-800"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />{error}</p>}
        <Button type="submit" className="w-full rounded-full" disabled={request.isPending || confirm.isPending}>{!sent ? (request.isPending ? "Sending…" : "Send OTP") : confirm.isPending ? "Checking…" : "Verify and log in"}</Button>
        {sent && <Button type="button" variant="ghost" className="w-full rounded-full text-xs" disabled={cooldown > 0 || request.isPending} onClick={() => request.mutate(phone)}>{cooldown > 0 ? `Resend OTP in ${cooldown}s` : "Resend OTP"}</Button>}
      </form>
      <p className="mt-5 text-center text-xs text-muted-foreground"><LegalLinks /></p>
    </div>
  </Shell>;
}

type DeliveryOrder = Awaited<ReturnType<ReturnType<typeof trpc.useUtils>["client"]["delivery"]["orders"]["query"]>>[number];

type StepExtras = { cashCollected: boolean; deliveryOtp?: string; photoUrl?: string };

function mapsLink(order: DeliveryOrder) {
  if (order.navigation) return `https://www.google.com/maps/dir/?api=1&destination=${order.navigation.latitude},${order.navigation.longitude}&travelmode=two-wheeler`;
  if (order.customer.address) return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(order.customer.address)}`;
  return null;
}

/** Proof of delivery: photo at the door + the customer's 4-digit code. */
function DeliveryProof({ order, photoUrl, setPhotoUrl, otp, setOtp }: { order: DeliveryOrder; photoUrl: string | null; setPhotoUrl: (url: string | null) => void; otp: string; setOtp: (code: string) => void }) {
  const upload = trpc.delivery.uploadProof.useMutation();
  const [preview, setPreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  async function choose(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    try {
      const photo = await preparePhoto(file);
      setPreview(photo.previewUrl);
      const result = await upload.mutateAsync({ orderId: order.id, mimeType: photo.mimeType, dataBase64: photo.dataBase64 });
      setPhotoUrl(result.url);
      toast.success("Delivery photo saved");
    } catch (error) {
      setPhotoUrl(null); setPreview(null);
      toast.error(error instanceof Error ? error.message : "Could not upload the photo.");
    } finally { setUploading(false); }
  }
  return <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
    <p className="text-xs font-bold uppercase tracking-wide text-emerald-900">Before Delivered / डिलीवर से पहले</p>
    <label className={`flex cursor-pointer items-center gap-3 rounded-xl border bg-white px-3 py-2.5 text-sm font-semibold ${photoUrl ? "border-emerald-400 text-emerald-900" : "text-foreground"}`}>
      {preview ? <img src={preview} alt="Delivery photo" className="h-12 w-12 rounded-lg object-cover" /> : <span className="grid h-12 w-12 place-items-center rounded-lg bg-emerald-100 text-emerald-800"><Camera className="h-5 w-5" /></span>}
      <span>{uploading ? "Uploading photo…" : photoUrl ? "Photo saved ✓ (tap to retake)" : "1. Take delivery photo / फोटो लें"}</span>
      <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={event => { void choose(event.target.files?.[0]); event.target.value = ""; }} aria-label="Take delivery photo" />
    </label>
    {order.needsDoorOtp && <label className="block">
      <span className="flex items-center gap-1.5 text-sm font-semibold"><KeyRound className="h-4 w-4 text-emerald-800" />2. Customer's delivery code / ग्राहक का कोड</span>
      <Input value={otp} onChange={event => setOtp(event.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" placeholder="4-digit code" aria-label="Delivery code" className="mt-1 h-11 bg-white text-center text-lg tracking-[.5em]" />
      <span className="mt-1 block text-[11px] text-muted-foreground">Ask the customer — the code is shown in their HariCart app under this order.</span>
    </label>}
  </div>;
}

function OrderCard({ order, busy, onStep, onReject }: { order: DeliveryOrder; busy: boolean; onStep: (status: Exclude<DeliveryStatus, "assigned">, extras: StepExtras) => void; onReject: () => void }) {
  const [cashCollected, setCashCollected] = useState(false);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [otp, setOtp] = useState("");
  const next = nextDeliveryStatus(order.deliveryStatus as DeliveryStatus | null) as Exclude<DeliveryStatus, "assigned"> | null;
  const cancelled = order.status === "cancelled";
  const needsCash = next === "delivered" && order.paymentMethod === "cash_on_delivery" && order.paymentStatus !== "paid";
  const waitingForShop = next === "picked_up" && order.status === "placed";
  const currentIndex = order.deliveryStatus ? DELIVERY_STATUSES.indexOf(order.deliveryStatus as DeliveryStatus) : -1;
  const address = [order.customer.blockNumber && `Block ${order.customer.blockNumber}`, order.customer.flatNumber && `Flat ${order.customer.flatNumber}`].filter(Boolean).join(", ") || `Flat ${order.customer.apartmentUnit}`;

  return <article className={`rounded-[1.25rem] border bg-card p-4 ${order.deliveryStatus === "assigned" && !cancelled ? "border-primary ring-2 ring-primary/20" : ""}`}>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><p className="text-xs font-semibold text-muted-foreground">{order.orderNumber}</p><p className="mt-0.5 text-lg font-semibold">{order.customer.name}</p></div>
      <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${cancelled ? "bg-rose-100 text-rose-800" : order.deliveryStatus === "delivered" ? "bg-emerald-100 text-emerald-800" : "bg-accent text-primary"}`}>{cancelled ? "Cancelled" : DELIVERY_STATUS_LABEL[order.deliveryStatus as DeliveryStatus] || "—"}</span>
    </div>

    <div className="mt-3 grid gap-2 text-sm">
      <p className="flex items-start gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><span>{order.customer.address ? <span className="font-semibold">{order.customer.address}</span> : <><span className="font-semibold">{address}</span>{order.customer.building ? <span className="text-muted-foreground"> · {order.customer.building}</span> : null}</>}</span></p>
      {!cancelled && order.status !== "delivered" && mapsLink(order) && <a href={mapsLink(order)!} target="_blank" rel="noreferrer" className="ml-6 inline-flex w-fit items-center gap-1.5 rounded-full bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white"><Navigation className="h-3.5 w-3.5" />Navigate in Google Maps</a>}
      <p className="flex items-center gap-2"><Phone className="h-4 w-4 shrink-0 text-primary" />{order.customer.phoneVisible && order.customer.phone ? <a href={`tel:${order.customer.phone}`} className="font-semibold text-primary underline-offset-2 hover:underline">{order.customer.phone}</a> : <span className="text-muted-foreground">{order.customer.phone || "No phone"} (hidden after the order is finished)</span>}</p>
      <p className="flex items-center gap-2"><IndianRupee className="h-4 w-4 shrink-0 text-primary" /><span><span className="font-semibold">₹{Number(order.total).toFixed(2)}</span> · {paymentText(order.paymentMethod, order.paymentStatus)}</span></p>
      {order.note && <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs">Note: {order.note}</p>}
    </div>

    <ul className="mt-3 divide-y rounded-xl border text-sm">{order.items.map(item => <li key={item.id} className={`flex justify-between gap-2 px-3 py-2 ${item.itemStatus === "out_of_stock" ? "text-muted-foreground line-through" : ""}`}><span><Package className="mr-1.5 inline h-3.5 w-3.5" />{item.title}{item.variantTitle ? ` (${item.variantTitle})` : ""}</span><span className="font-semibold">× {item.quantity}</span></li>)}</ul>

    {!cancelled && <ol className="mt-3 flex flex-wrap gap-1.5 text-[11px]">{DELIVERY_STATUSES.map((step, index) => <li key={step} className={`rounded-full px-2 py-0.5 font-semibold ${index <= currentIndex ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>{DELIVERY_STATUS_LABEL[step]}</li>)}</ol>}
    <p className="mt-2 flex flex-wrap gap-x-3 text-[11px] text-muted-foreground"><span><Clock className="mr-1 inline h-3 w-3" />Assigned {time(order.assignedAt) || "—"}</span>{order.deliveredAt && <span><CheckCircle2 className="mr-1 inline h-3 w-3" />Delivered {time(order.deliveredAt)}</span>}</p>
    {cancelled && <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-800">This order was cancelled{order.cancelReason ? `: ${order.cancelReason}` : "."} You do not need to deliver it.</p>}

    {order.deliveryPhotoUrl && <a href={order.deliveryPhotoUrl} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-2 text-xs font-semibold text-primary"><img src={order.deliveryPhotoUrl} alt="Delivery proof" className="h-10 w-10 rounded-lg object-cover" />Delivery photo</a>}
    {!cancelled && next && <div className="mt-4 space-y-2">
      {next === "delivered" && <DeliveryProof order={order} photoUrl={photoUrl} setPhotoUrl={setPhotoUrl} otp={otp} setOtp={setOtp} />}
      {needsCash && <label className="flex items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900"><input type="checkbox" checked={cashCollected} onChange={event => setCashCollected(event.target.checked)} className="h-4 w-4" />Cash collected: ₹{Number(order.total).toFixed(2)}</label>}
      {waitingForShop && <p className="text-xs text-muted-foreground">Waiting for the shop to confirm this order before pick-up.</p>}
      <Button className="h-11 w-full rounded-full text-base" disabled={busy || waitingForShop || (needsCash && !cashCollected) || (next === "delivered" && (!photoUrl || (order.needsDoorOtp && otp.length !== 4)))} onClick={() => onStep(next, { cashCollected, ...(next === "delivered" ? { photoUrl: photoUrl || undefined, deliveryOtp: otp || undefined } : {}) })}>{busy ? "Saving…" : NEXT_DELIVERY_ACTION_LABEL[order.deliveryStatus as DeliveryStatus]}</Button>
      {order.deliveryStatus === "assigned" && <Button variant="outline" className="h-10 w-full rounded-full border-rose-200 text-rose-700" disabled={busy} onClick={onReject}><X className="mr-1 h-4 w-4" />Reject this order / मना करें</Button>}
    </div>}
  </article>;
}

const SEND_EVERY_MS = 15_000;

/**
 * Live tracking: while he has an order Out for Delivery, his phone's location is sent every 15 seconds
 * so the customer can see him on the map. It stops by itself after his last delivery.
 */
function LiveLocationSharer({ active, onDuty }: { active: boolean; onDuty: boolean }) {
  const share = trpc.delivery.shareLocation.useMutation();
  const stop = trpc.delivery.stopSharing.useMutation();
  const [paused, setPaused] = useState(false);
  const [state, setState] = useState<"idle" | "sharing" | "denied" | "unsupported">("idle");
  const lastSent = useRef(0);
  const wasSharing = useRef(false);

  useEffect(() => {
    if (!active || paused) {
      if (wasSharing.current) { wasSharing.current = false; stop.mutate(); }
      setState("idle");
      return;
    }
    if (typeof navigator === "undefined" || !navigator.geolocation) { setState("unsupported"); return; }
    const watchId = navigator.geolocation.watchPosition(position => {
      setState("sharing");
      wasSharing.current = true;
      if (Date.now() - lastSent.current < SEND_EVERY_MS) return;
      lastSent.current = Date.now();
      share.mutate({ latitude: position.coords.latitude, longitude: position.coords.longitude, accuracyMeters: position.coords.accuracy });
    }, error => setState(error.code === error.PERMISSION_DENIED ? "denied" : "idle"), { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 });
    return () => navigator.geolocation.clearWatch(watchId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, paused]);

  if (!active) return null;
  const tone = state === "sharing" ? "bg-emerald-50 text-emerald-900 border-emerald-200" : state === "denied" || state === "unsupported" ? "bg-rose-50 text-rose-900 border-rose-200" : "bg-amber-50 text-amber-900 border-amber-200";
  return <div className={`mt-4 flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-sm ${tone}`}>
    <span className="flex items-center gap-2"><LocateFixed className="h-4 w-4 shrink-0" />{paused ? (onDuty ? "Location is off. You will NOT get new orders until it is on." : "Live location is off. Customers cannot see you on the map.") : state === "sharing" ? (onDuty ? "Duty ON: sharing your location so nearby orders reach you." : "Sharing your live location with the customer.") : state === "denied" ? "Location permission is blocked. Allow location for this site in your browser settings." : state === "unsupported" ? "This phone/browser cannot share location." : "Turning on live location…"}</span>
    {state !== "unsupported" && <Button size="sm" variant="outline" className="shrink-0 rounded-full bg-white" onClick={() => setPaused(value => !value)}>{paused ? "Turn on" : "Turn off"}</Button>}
  </div>;
}

type Offer = Awaited<ReturnType<ReturnType<typeof trpc.useUtils>["client"]["delivery"]["offers"]["query"]>>[number];

function OfferCard({ offer, busy, onAnswer }: { offer: Offer; busy: boolean; onAnswer: (accept: boolean) => void }) {
  const [left, setLeft] = useState(offer.secondsLeft);
  useEffect(() => { setLeft(offer.secondsLeft); }, [offer.secondsLeft]);
  useEffect(() => {
    const timer = window.setInterval(() => setLeft(seconds => Math.max(0, seconds - 1)), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return <article className="rounded-[1.25rem] border-2 border-emerald-500 bg-card p-4 shadow-sm">
    <div className="flex items-start justify-between gap-2">
      <div><p className="text-xs font-bold uppercase tracking-wide text-emerald-700">New order / नया ऑर्डर</p><p className="mt-0.5 text-lg font-semibold">{offer.orderNumber}</p></div>
      <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-sm font-bold ${left <= 10 ? "bg-rose-100 text-rose-800" : "bg-emerald-100 text-emerald-800"}`}><Timer className="h-4 w-4" />{left}s</span>
    </div>
    <div className="mt-3 grid gap-1.5 text-sm">
      <p className="flex items-center gap-2"><MapPin className="h-4 w-4 text-emerald-700" />{offer.area}{offer.distanceMeters ? <span className="text-muted-foreground"> · {formatDistance(offer.distanceMeters)} away</span> : null}</p>
      <p className="flex items-center gap-2"><Package className="h-4 w-4 text-emerald-700" />{offer.itemCount} items · <span className="font-semibold">₹{Number(offer.total).toFixed(2)}</span> · {offer.paymentMethod === "cash_on_delivery" ? "Cash on Delivery" : "Paid / UPI"}</p>
    </div>
    <div className="mt-4 grid grid-cols-2 gap-2">
      <Button variant="outline" className="h-12 rounded-full border-rose-200 text-base text-rose-700" disabled={busy || left <= 0} onClick={() => onAnswer(false)}>Reject</Button>
      <Button className="h-12 rounded-full bg-emerald-600 text-base hover:bg-emerald-700" disabled={busy || left <= 0} onClick={() => onAnswer(true)}>{busy ? "…" : "Accept"}</Button>
    </div>
  </article>;
}

function DutySwitch({ onDuty, busy, onChange }: { onDuty: boolean; busy: boolean; onChange: (on: boolean) => void }) {
  return <button type="button" disabled={busy} onClick={() => onChange(!onDuty)} aria-pressed={onDuty}
    className={`mt-4 flex w-full items-center justify-between gap-3 rounded-[1.25rem] px-5 py-4 text-left transition ${onDuty ? "bg-emerald-500 text-white" : "bg-white/10 text-white"} ${busy ? "opacity-60" : ""}`}>
    <span><span className="block text-2xl font-bold">{onDuty ? "Duty ON" : "Duty OFF"}</span><span className="block text-xs text-white/80">{onDuty ? "You are getting new orders · ड्यूटी चालू" : "Tap to start getting orders · ड्यूटी बंद"}</span></span>
    <span className={`grid h-14 w-14 place-items-center rounded-full ${onDuty ? "bg-white text-emerald-600" : "bg-white/20 text-white"}`}><Power className="h-7 w-7" /></span>
  </button>;
}

export default function DeliveryDashboard() {
  const { user, isAuthenticated, loading, logout } = useAuth();
  const isDeliveryBoy = isAuthenticated && user?.role === "delivery_boy";
  const me = trpc.delivery.me.useQuery(undefined, { enabled: isDeliveryBoy, refetchInterval: REFRESH_MS * 3 });
  const orders = trpc.delivery.orders.useQuery(undefined, { enabled: isDeliveryBoy, refetchInterval: REFRESH_MS });
  const offers = trpc.delivery.offers.useQuery(undefined, { enabled: isDeliveryBoy, refetchInterval: 5_000 });
  const [tab, setTab] = useState<"new" | "active" | "done">("active");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [busyOffer, setBusyOffer] = useState<number | null>(null);
  const duty = trpc.delivery.setDuty.useMutation({
    onSuccess: data => { void me.refetch(); void offers.refetch(); toast.success(data.onDuty ? "Duty ON — new orders will come to you." : "Duty OFF — no new orders. Finish the orders you already have."); },
    onError: error => toast.error(error.message),
  });
  const answer = trpc.delivery.respondOffer.useMutation({
    onSuccess: data => { void offers.refetch(); void orders.refetch(); void me.refetch(); if (data.accepted) { toast.success("Order accepted. Go to the shop to pick it up."); setTab("active"); } else toast("Order rejected."); },
    onError: error => { toast.error(error.message); void offers.refetch(); },
    onSettled: () => setBusyOffer(null),
  });
  const rejectAssigned = trpc.delivery.rejectAssigned.useMutation({
    onSuccess: () => { void orders.refetch(); void me.refetch(); toast("Order returned to the owner."); },
    onError: error => toast.error(error.message),
    onSettled: () => setBusyId(null),
  });
  const seenOffers = useRef(new Set<number>());
  useEffect(() => {
    const fresh = (offers.data || []).filter(offer => !seenOffers.current.has(offer.offerId));
    if (!fresh.length) return;
    fresh.forEach(offer => seenOffers.current.add(offer.offerId));
    setTab("new");
    try { navigator.vibrate?.([300, 120, 300]); } catch { /* not supported */ }
  }, [offers.data]);
  const update = trpc.delivery.updateStatus.useMutation({
    onSuccess: data => { void orders.refetch(); void me.refetch(); toast.success(`Saved: ${DELIVERY_STATUS_LABEL[data.deliveryStatus]}`); },
    onError: error => { toast.error(error.message); void orders.refetch(); },
    onSettled: () => setBusyId(null),
  });

  if (loading) return <Shell><p className="py-20 text-center text-muted-foreground">Loading…</p></Shell>;
  if (!isAuthenticated) return <DeliveryLogin />;
  if (!isDeliveryBoy) {
    return <Shell><div className="mx-auto mt-10 max-w-md rounded-[1.5rem] border border-dashed bg-card p-8 text-center"><ShieldAlert className="mx-auto h-10 w-10 text-primary" /><h1 className="mt-4 font-editorial text-2xl font-semibold">This page is only for delivery partners</h1><p className="mt-2 text-sm text-muted-foreground">Your account cannot open the delivery dashboard.</p><div className="mt-5 flex justify-center gap-2"><Link href={user?.role === "admin" ? "/admin" : "/"}><Button className="rounded-full">{user?.role === "admin" ? "Open Admin Panel" : "Go to HariCart"}</Button></Link><Button variant="outline" className="rounded-full" onClick={() => void logout()}>Log out</Button></div></div></Shell>;
  }

  const rows = orders.data || [];
  const open = rows.filter(order => order.status !== "delivered" && order.status !== "cancelled");
  const newAssigned = open.filter(order => order.deliveryStatus === "assigned");
  const active = open.filter(order => order.deliveryStatus !== "assigned");
  const done = rows.filter(order => order.status === "delivered" || order.status === "cancelled");
  const offerRows = offers.data || [];
  const shown = tab === "new" ? newAssigned : tab === "active" ? active : done;
  const onDuty = Boolean(me.data?.onDuty);
  const tabButton = (key: typeof tab, label: string, count: number) => <button type="button" onClick={() => setTab(key)} className={`flex-1 rounded-full px-3 py-1.5 font-semibold ${tab === key ? "bg-emerald-600 text-white" : "text-muted-foreground"}`}>{label} ({count})</button>;

  return <Shell right={<div className="flex items-center gap-1.5"><NotificationBell /><Button variant="ghost" size="sm" className="rounded-full" onClick={() => void logout()} aria-label="Log out"><LogOut className="h-4 w-4" /></Button></div>}>
    <section className="rounded-[1.5rem] bg-[#0f4d2c] p-5 text-white">
      <div className="flex items-center gap-3">
        {me.data?.photoUrl ? <img src={me.data.photoUrl} alt="" className="h-14 w-14 rounded-2xl border-2 border-white/40 object-cover" /> : <RiderLogo size={56} />}
        <div className="min-w-0"><p className="text-xs font-bold uppercase tracking-[.16em] text-white/70">Delivery Partner</p><h1 className="truncate font-editorial text-2xl font-semibold">Hi, {me.data?.name || user?.name || "partner"}</h1>{me.data?.vehicle && <p className="truncate text-xs text-white/75">{me.data.vehicle}{me.data.vehicleNumber ? ` · ${me.data.vehicleNumber}` : ""}</p>}</div>
      </div>
      {me.data && <DutySwitch onDuty={onDuty} busy={duty.isPending} onChange={on => duty.mutate({ on })} />}
      <div className="mt-4 grid grid-cols-3 gap-2 text-center">
        <div className="rounded-xl bg-white/10 p-3"><p className="text-2xl font-semibold">{me.data?.activeOrders ?? active.length}</p><p className="text-[11px] text-white/70">Open orders</p></div>
        <div className="rounded-xl bg-white/10 p-3"><p className="text-2xl font-semibold">{me.data?.deliveredToday ?? 0}</p><p className="text-[11px] text-white/70">Delivered today</p></div>
        <div className="rounded-xl bg-white/10 p-3"><p className="text-2xl font-semibold">{me.data?.deliveredTotal ?? 0}</p><p className="text-[11px] text-white/70">All deliveries</p></div>
      </div>
    </section>
    {me.data?.earningsEnabled && <section className="mt-4 grid grid-cols-2 gap-2 rounded-[1.25rem] border bg-card p-4 text-center">
      <div><p className="text-xs text-muted-foreground">Earned today / आज</p><p className="text-2xl font-semibold text-emerald-700">₹{Number(me.data.earnedToday).toFixed(0)}</p></div>
      <div><p className="text-xs text-muted-foreground">Total earnings / कुल</p><p className="text-2xl font-semibold">₹{Number(me.data.earnedTotal).toFixed(0)}</p></div>
      <p className="col-span-2 text-[11px] text-muted-foreground">₹{me.data.payoutPerDelivery} per delivery</p>
    </section>}
    <LiveLocationSharer active={onDuty || rows.some(order => order.status === "out_for_delivery")} onDuty={onDuty} />
    {!onDuty && me.data && <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">You are on Duty OFF. You will not get new orders. Orders you already accepted stay with you until delivered.</p>}

    <div className="mt-5 flex items-center justify-between gap-2">
      <div className="flex flex-1 rounded-full border bg-card p-1 text-sm">
        {tabButton("new", "New", offerRows.length + newAssigned.length)}
        {tabButton("active", "Active", active.length)}
        {tabButton("done", "Completed", done.length)}
      </div>
      <Button variant="ghost" size="sm" className="rounded-full" onClick={() => void orders.refetch()} disabled={orders.isFetching}><RefreshCcw className={`mr-1 h-4 w-4 ${orders.isFetching ? "animate-spin" : ""}`} />Refresh</Button>
    </div>

    <div className="mt-4 space-y-4">
      {tab === "new" && offerRows.map(offer => <OfferCard key={offer.offerId} offer={offer} busy={busyOffer === offer.offerId} onAnswer={accept => { setBusyOffer(offer.offerId); answer.mutate({ offerId: offer.offerId, accept }); }} />)}
      {shown.map(order => <OrderCard key={order.id} order={order} busy={busyId === order.id} onReject={() => { const reason = window.prompt("Why are you rejecting this order? (optional)") ?? undefined; setBusyId(order.id); rejectAssigned.mutate({ orderId: order.id, reason: reason || undefined }); }} onStep={(status, extras) => { setBusyId(order.id); update.mutate({ orderId: order.id, status, ...extras }); }} />)}
      {!shown.length && !(tab === "new" && offerRows.length) && <p className="rounded-[1.25rem] border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">{tab === "new" ? (onDuty ? "No new orders right now. Keep this page open — new orders will ring here." : "Turn Duty ON to get new orders.") : tab === "active" ? "No active deliveries." : "No completed orders yet."}</p>}
    </div>

    <section className="mt-6 rounded-[1.25rem] border bg-card p-4">
      <h2 className="flex items-center gap-2 font-semibold"><Headphones className="h-4 w-4 text-emerald-700" />Help & Support / सहायता</h2>
      <p className="mt-1 text-sm text-muted-foreground">Problem with an order, the customer, or the app? Call the HariCart owner.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {me.data?.supportPhone && <a href={`tel:${me.data.supportPhone}`}><Button variant="outline" className="rounded-full"><Phone className="mr-1 h-4 w-4" />Call owner</Button></a>}
        {me.data?.supportPhone && <a href={`https://wa.me/${me.data.supportPhone.replace(/\D/g, "")}`} target="_blank" rel="noreferrer"><Button variant="outline" className="rounded-full">WhatsApp</Button></a>}
        <Button variant="ghost" className="rounded-full" onClick={() => setTab("done")}><History className="mr-1 h-4 w-4" />Delivery history</Button>
      </div>
    </section>
  </Shell>;
}