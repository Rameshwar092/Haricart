import { RiderLogo } from "@/components/RiderLogo";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { distanceMeters, formatDistance } from "@shared/geo";
import { VEHICLE_LABEL, type VehicleType } from "@shared/rider";
import { Copy, ExternalLink, Link2, MessageCircle, Radar, Send, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

function time(value: Date | string | null | undefined) {
  if (!value) return "—";
  return new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function vehicleText(type: string | null | undefined) {
  return type ? VEHICLE_LABEL[type as VehicleType] || type : null;
}

/** Rider numbers: total, pending, approved, rejected, Duty ON/OFF, active and completed deliveries. */
export function RiderStatsTiles({ compact = false }: { compact?: boolean }) {
  const stats = trpc.admin.delivery.stats.useQuery(undefined, { refetchInterval: 20_000 });
  const data = stats.data;
  const tiles: Array<[string, number | undefined, string]> = [
    ["Total riders", data?.total, "bg-white"],
    ["Pending approval", data?.pending, data?.pending ? "bg-amber-50 border-amber-200" : "bg-white"],
    ["Approved", data?.approved, "bg-white"],
    ["Rejected", data?.rejected, "bg-white"],
    ["Duty ON", data?.dutyOn, "bg-emerald-50 border-emerald-200"],
    ["Duty OFF", data?.dutyOff, "bg-white"],
    ["Active deliveries", data?.activeDeliveries, "bg-white"],
    ["Completed deliveries", data?.completedDeliveries, "bg-white"],
  ];
  return <div className={`grid gap-2 ${compact ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-2 sm:grid-cols-4 xl:grid-cols-8"}`}>
    {tiles.map(([label, value, tone]) => <div key={label} className={`rounded-2xl border p-3 ${tone}`}><p className="text-2xl font-semibold">{value ?? "—"}</p><p className="text-[11px] font-medium text-muted-foreground">{label}</p></div>)}
  </div>;
}

/** "Share Delivery Partner": a unique registration link to send on WhatsApp or SMS. */
export function ShareRiderLink() {
  const utils = trpc.useUtils();
  const invites = trpc.admin.delivery.invites.useQuery();
  const [link, setLink] = useState<string | null>(null);
  const create = trpc.admin.delivery.createInvite.useMutation({
    onSuccess: data => { setLink(`${window.location.origin}${data.path}`); void utils.admin.delivery.invites.invalidate(); },
    onError: error => toast.error(error.message),
  });
  const revoke = trpc.admin.delivery.revokeInvite.useMutation({ onSuccess: () => { void utils.admin.delivery.invites.invalidate(); toast.success("Link cancelled. It cannot be used any more."); } });
  const message = link ? `Join HariCart as a Delivery Partner 🛵\nRegister here: ${link}\n(HariCart डिलीवरी पार्टनर बनने के लिए इस लिंक पर रजिस्टर करें)` : "";
  const copy = async () => {
    if (!link) return;
    try { await navigator.clipboard.writeText(link); toast.success("Link copied"); } catch { window.prompt("Copy this link:", link); }
  };

  return <div className="rounded-[1.5rem] border-2 border-emerald-200 bg-emerald-50/50 p-5">
    <div className="flex flex-wrap items-center gap-4">
      <RiderLogo size={52} />
      <div className="min-w-0 flex-1"><h2 className="font-editorial text-2xl font-semibold">Share Delivery Partner</h2><p className="text-sm text-muted-foreground">Send a registration link. The rider fills his details and photo; you approve him here before he gets any order.</p></div>
      <Button className="rounded-full bg-emerald-600 hover:bg-emerald-700" disabled={create.isPending} onClick={() => create.mutate({ days: 7 })}><Link2 className="mr-1.5 h-4 w-4" />{create.isPending ? "Creating…" : "Create registration link"}</Button>
    </div>
    {link && <div className="mt-4 rounded-2xl border bg-white p-3">
      <p className="break-all text-sm font-medium">{link}</p>
      <p className="mt-1 text-[11px] text-muted-foreground">Valid for 7 days. Anyone with this link can apply — you still approve each rider.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer"><Button size="sm" className="rounded-full bg-[#1f9d55] hover:bg-[#178a49]"><MessageCircle className="mr-1 h-4 w-4" />WhatsApp</Button></a>
        <a href={`sms:?body=${encodeURIComponent(message)}`}><Button size="sm" variant="outline" className="rounded-full"><Send className="mr-1 h-4 w-4" />SMS</Button></a>
        <Button size="sm" variant="outline" className="rounded-full" onClick={() => void copy()}><Copy className="mr-1 h-4 w-4" />Copy link</Button>
      </div>
    </div>}
    {Boolean(invites.data?.length) && <details className="mt-3 text-sm">
      <summary className="cursor-pointer text-xs font-semibold text-muted-foreground">Open links ({invites.data!.length})</summary>
      <ul className="mt-2 space-y-1.5">{invites.data!.map(invite => <li key={invite.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-white px-3 py-2 text-xs">
        <span>Created {time(invite.createdAt)} · expires {time(invite.expiresAt)} · {invite.registrations} registration(s)</span>
        <Button size="sm" variant="ghost" className="h-7 rounded-full text-rose-700" onClick={() => revoke.mutate({ id: invite.id })}><Trash2 className="mr-1 h-3.5 w-3.5" />Cancel link</Button>
      </li>)}</ul>
    </details>}
  </div>;
}

/**
 * Rider radar: the shop in the middle, the service-area circle (e.g. 2 km), and each Duty ON rider
 * placed by his real GPS distance and direction. Tap "Open in Maps" for the exact spot.
 */
export function RiderRadar() {
  const locations = trpc.admin.delivery.locations.useQuery(undefined, { refetchInterval: 15_000 });
  const area = locations.data?.area;
  const riders = locations.data?.riders || [];
  if (!area || area.latitude === null || area.longitude === null) {
    return <div className="rounded-[1.5rem] border bg-card p-5"><h2 className="flex items-center gap-2 font-semibold"><Radar className="h-5 w-5 text-emerald-700" />Rider locations</h2><p className="mt-2 text-sm text-muted-foreground">Set the shop location and delivery radius in <b>Settings → Service area</b> first. Automatic assignment and the 2 km check start after that.</p></div>;
  }
  const center = { latitude: area.latitude, longitude: area.longitude };
  const size = 280;
  const half = size / 2;
  const radiusMeters = area.radiusKm * 1000;
  const scale = (half - 22) / (radiusMeters * 1.25);
  const points = riders.map(rider => {
    const dy = distanceMeters(center, { latitude: rider.latitude, longitude: center.longitude }) * (rider.latitude >= center.latitude ? -1 : 1);
    const dx = distanceMeters(center, { latitude: center.latitude, longitude: rider.longitude }) * (rider.longitude >= center.longitude ? 1 : -1);
    const distance = distanceMeters(center, rider);
    const fresh = Date.now() - new Date(rider.updatedAt).getTime() < 5 * 60_000;
    const clamp = (value: number) => Math.max(-half + 10, Math.min(half - 10, value));
    return { ...rider, x: half + clamp(dx * scale), y: half + clamp(dy * scale), distance, fresh, inside: distance <= radiusMeters };
  });

  return <div className="rounded-[1.5rem] border bg-card p-5">
    <h2 className="flex items-center gap-2 font-semibold"><Radar className="h-5 w-5 text-emerald-700" />Duty ON riders — live location</h2>
    <p className="text-xs text-muted-foreground">Green circle = {area.radiusKm} km delivery area around the shop{area.label ? ` (${area.label})` : ""}. Updated every 15 seconds.</p>
    <div className="mt-4 grid items-start gap-4 md:grid-cols-[280px_1fr]">
      <svg viewBox={`0 0 ${size} ${size}`} className="mx-auto w-full max-w-[280px]" role="img" aria-label="Map of riders around the shop">
        <rect width={size} height={size} rx="24" fill="#f3f8f4" />
        <circle cx={half} cy={half} r={radiusMeters * scale} fill="#1f9d5522" stroke="#1f9d55" strokeWidth="2" strokeDasharray="6 4" />
        <circle cx={half} cy={half} r={radiusMeters * scale / 2} fill="none" stroke="#1f9d5544" />
        <text x={half} y={half - radiusMeters * scale - 4} textAnchor="middle" fontSize="10" fill="#0f6b3a">{area.radiusKm} km</text>
        <text x={half} y="14" textAnchor="middle" fontSize="10" fill="#64748b">N</text>
        <rect x={half - 9} y={half - 9} width="18" height="18" rx="5" fill="#0f6b3a" />
        <text x={half} y={half + 4} textAnchor="middle" fontSize="11" fill="#fff">🏪</text>
        {points.map(point => <g key={point.userId}>
          <circle cx={point.x} cy={point.y} r="9" fill={!point.fresh ? "#94a3b8" : point.inside ? "#1f9d55" : "#e11d48"} stroke="#fff" strokeWidth="2" />
          <text x={point.x} y={point.y - 13} textAnchor="middle" fontSize="10" fontWeight="600" fill="#0f172a">{(point.name || "Rider").split(" ")[0]}</text>
        </g>)}
      </svg>
      <ul className="space-y-2 text-sm">
        {points.map(point => <li key={point.userId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2">
          <span className="flex items-center gap-2">{point.photoUrl ? <img src={point.photoUrl} alt="" className="h-8 w-8 rounded-full object-cover" /> : <span className="h-8 w-8 rounded-full bg-emerald-100" />}<span><span className="font-semibold">{point.name || `Rider #${point.userId}`}</span><span className="block text-[11px] text-muted-foreground">{formatDistance(point.distance)} from shop · {point.fresh ? `updated ${time(point.updatedAt)}` : "location old (not getting orders)"}{!point.inside ? " · outside area" : ""}</span></span></span>
          <a href={`https://www.google.com/maps/search/?api=1&query=${point.latitude},${point.longitude}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-primary"><ExternalLink className="h-3.5 w-3.5" />Open in Maps</a>
        </li>)}
        {!points.length && <li className="rounded-xl border border-dashed p-4 text-muted-foreground">No rider is on Duty ON with location sharing right now.</li>}
      </ul>
    </div>
  </div>;
}

/** One rider's past orders, for the rider card. */
export function RiderHistory({ userId }: { userId: number }) {
  const history = trpc.admin.delivery.riderHistory.useQuery({ userId });
  return <ul className="mt-2 max-h-60 space-y-1 overflow-y-auto border-t pt-2 text-xs">
    {(history.data || []).map(row => <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/50 px-2.5 py-1.5">
      <span><b>{row.orderNumber}</b> · Flat {row.apartmentUnit} · ₹{Number(row.total).toFixed(0)} · {row.status}{row.riderPayout ? ` · earned ₹${Number(row.riderPayout).toFixed(0)}` : ""}</span>
      <span className="flex items-center gap-2 text-muted-foreground">{time(row.deliveredAt)}{row.deliveryPhotoUrl && <a href={row.deliveryPhotoUrl} target="_blank" rel="noreferrer" className="font-semibold text-primary">Photo</a>}</span>
    </li>)}
    {history.isLoading && <li className="text-muted-foreground">Loading…</li>}
    {!history.isLoading && !history.data?.length && <li className="text-muted-foreground">No deliveries yet.</li>}
  </ul>;
}

/**
 * Settings → Service area (shop location + delivery radius, default 2 KM) and automatic assignment rules.
 * The radius is checked on the server when a customer saves an address and when an order is placed.
 */
export function RiderSettingsPanel() {
  const utils = trpc.useUtils();
  const settings = trpc.admin.delivery.riderSettings.useQuery();
  const [area, setArea] = useState<{ latitude: string; longitude: string; radiusKm: string; label: string } | null>(null);
  const [rules, setRules] = useState<{ autoAssign: boolean; offerTimeoutSeconds: string; maxActiveOrders: string; payoutPerDelivery: string; locationFreshMinutes: string } | null>(null);
  const [locating, setLocating] = useState(false);
  const currentArea = area ?? (settings.data ? { latitude: settings.data.area.latitude?.toString() ?? "", longitude: settings.data.area.longitude?.toString() ?? "", radiusKm: String(settings.data.area.radiusKm), label: settings.data.area.label } : null);
  const currentRules = rules ?? (settings.data ? { autoAssign: settings.data.rules.autoAssign, offerTimeoutSeconds: String(settings.data.rules.offerTimeoutSeconds), maxActiveOrders: String(settings.data.rules.maxActiveOrders), payoutPerDelivery: String(settings.data.rules.payoutPerDelivery), locationFreshMinutes: String(settings.data.rules.locationFreshMinutes) } : null);
  const saveArea = trpc.admin.delivery.setServiceArea.useMutation({ onSuccess: data => { setArea(null); void utils.admin.delivery.riderSettings.invalidate(); void utils.admin.delivery.locations.invalidate(); void utils.commerce.serviceArea.invalidate(); toast.success(`Service area saved: ${data.radiusKm} km around the shop.`); }, onError: error => toast.error(error.message) });
  const saveRules = trpc.admin.delivery.setRiderRules.useMutation({ onSuccess: () => { setRules(null); void utils.admin.delivery.riderSettings.invalidate(); toast.success("Rider rules saved."); }, onError: error => toast.error(error.message) });
  if (!currentArea || !currentRules) return <div className="mt-6 rounded-[1.5rem] border bg-card p-6 text-sm text-muted-foreground">Loading delivery settings…</div>;

  const useMyLocation = () => {
    if (!navigator.geolocation) { toast.error("This browser cannot read location."); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(position => {
      setLocating(false);
      setArea({ ...currentArea, latitude: position.coords.latitude.toFixed(6), longitude: position.coords.longitude.toFixed(6) });
      toast.success(`Location found (±${Math.round(position.coords.accuracy)} m). Press Save to keep it.`);
    }, error => { setLocating(false); toast.error(error.code === error.PERMISSION_DENIED ? "Location permission is blocked. Allow it in the browser settings." : "Could not read your location. Try again outside or enter it by hand."); }, { enableHighAccuracy: true, timeout: 20_000 });
  };
  const field = "mt-1 h-10 w-full rounded-xl border bg-background px-3 text-sm";

  return <section className="mt-6 grid gap-6 lg:grid-cols-2">
    <form className="rounded-[1.5rem] border bg-card p-6" onSubmit={event => { event.preventDefault(); saveArea.mutate({ latitude: Number(currentArea.latitude), longitude: Number(currentArea.longitude), radiusKm: Number(currentArea.radiusKm), label: currentArea.label || undefined }); }}>
      <p className="text-xs font-bold uppercase tracking-[.16em] text-emerald-700">Service area</p>
      <h2 className="mt-1 font-editorial text-2xl font-semibold">Delivery radius</h2>
      <p className="mt-1 text-sm text-muted-foreground">Customers outside this circle cannot save an address or order. Riders get automatic orders only while inside it. Stand in the shop and tap “Use my current location”.</p>
      <Button type="button" variant="outline" className="mt-4 rounded-full" disabled={locating} onClick={useMyLocation}>{locating ? "Finding location…" : "📍 Use my current location as the shop"}</Button>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <label className="text-xs font-semibold text-muted-foreground">Latitude<input className={field} inputMode="decimal" value={currentArea.latitude} onChange={event => setArea({ ...currentArea, latitude: event.target.value })} placeholder="26.8467" required /></label>
        <label className="text-xs font-semibold text-muted-foreground">Longitude<input className={field} inputMode="decimal" value={currentArea.longitude} onChange={event => setArea({ ...currentArea, longitude: event.target.value })} placeholder="80.9462" required /></label>
        <label className="text-xs font-semibold text-muted-foreground">Radius (km)<input className={field} type="number" min="0.2" max="50" step="0.1" value={currentArea.radiusKm} onChange={event => setArea({ ...currentArea, radiusKm: event.target.value })} required /></label>
        <label className="text-xs font-semibold text-muted-foreground">Name (optional)<input className={field} value={currentArea.label} onChange={event => setArea({ ...currentArea, label: event.target.value })} placeholder="GreenGate shop" maxLength={120} /></label>
      </div>
      {currentArea.latitude && currentArea.longitude && <a className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-primary" href={`https://www.google.com/maps/search/?api=1&query=${currentArea.latitude},${currentArea.longitude}`} target="_blank" rel="noreferrer"><ExternalLink className="h-3.5 w-3.5" />Check this point in Google Maps</a>}
      <div className="mt-4"><Button type="submit" className="rounded-full bg-emerald-600 hover:bg-emerald-700" disabled={saveArea.isPending}>{saveArea.isPending ? "Saving…" : "Save service area"}</Button></div>
      {settings.data?.area.latitude === null && <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">Not set yet: the 2 km check and automatic rider assignment are OFF until you save the shop location.</p>}
    </form>

    <form className="rounded-[1.5rem] border bg-card p-6" onSubmit={event => { event.preventDefault(); saveRules.mutate({ autoAssign: currentRules.autoAssign, offerTimeoutSeconds: Number(currentRules.offerTimeoutSeconds), maxActiveOrders: Number(currentRules.maxActiveOrders), payoutPerDelivery: Number(currentRules.payoutPerDelivery || 0), locationFreshMinutes: Number(currentRules.locationFreshMinutes) }); }}>
      <p className="text-xs font-bold uppercase tracking-[.16em] text-emerald-700">Riders</p>
      <h2 className="mt-1 font-editorial text-2xl font-semibold">Automatic assignment</h2>
      <label className="mt-4 flex items-center justify-between gap-3 rounded-xl border p-3 text-sm"><span><span className="font-semibold">Assign new orders automatically</span><span className="block text-xs text-muted-foreground">Nearest Duty ON rider gets the order with Accept / Reject.</span></span><input type="checkbox" className="h-5 w-5 accent-emerald-600" checked={currentRules.autoAssign} onChange={event => setRules({ ...currentRules, autoAssign: event.target.checked })} /></label>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <label className="text-xs font-semibold text-muted-foreground">Time to accept (seconds)<input className={field} type="number" min="20" max="600" value={currentRules.offerTimeoutSeconds} onChange={event => setRules({ ...currentRules, offerTimeoutSeconds: event.target.value })} /></label>
        <label className="text-xs font-semibold text-muted-foreground">Max orders per rider<input className={field} type="number" min="1" max="5" value={currentRules.maxActiveOrders} onChange={event => setRules({ ...currentRules, maxActiveOrders: event.target.value })} /></label>
        <label className="text-xs font-semibold text-muted-foreground">Rider earning per delivery (₹, 0 = hide)<input className={field} type="number" min="0" max="500" step="1" value={currentRules.payoutPerDelivery} onChange={event => setRules({ ...currentRules, payoutPerDelivery: event.target.value })} /></label>
        <label className="text-xs font-semibold text-muted-foreground">GPS must be newer than (minutes)<input className={field} type="number" min="1" max="30" value={currentRules.locationFreshMinutes} onChange={event => setRules({ ...currentRules, locationFreshMinutes: event.target.value })} /></label>
      </div>
      <div className="mt-4"><Button type="submit" className="rounded-full bg-emerald-600 hover:bg-emerald-700" disabled={saveRules.isPending}>{saveRules.isPending ? "Saving…" : "Save rider rules"}</Button></div>
    </form>
  </section>;
}