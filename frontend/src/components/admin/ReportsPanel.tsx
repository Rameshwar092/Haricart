import { describeDeliveryFeeRule, freeDeliveryFrom, MAX_DELIVERY_FEE_SLABS } from "@shared/delivery-fee";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { trpc } from "@/lib/trpc";
import { Banknote, BarChart3, IndianRupee, Package, ShoppingBag, Store, Truck, Users } from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";

type Days = 7 | 30 | 90;
type Report = {
  days: number;
  totals: { orders: number; sales: number; goodsValue: number; deliveryFees: number; deliveredOrders: number; cancelledOrders: number; buyingCustomers: number; averageOrderValue: number };
  daily: Array<{ day: string; orders: number; sales: number }>;
  topProducts: Array<{ title: string; quantity: number; sales: number }>;
  payments: Array<{ method: string; orders: number; amount: number; paid: number; pending: number }>;
  settlement: Array<{ shopId: number; name: string; commissionRate: number; deliveredOrders: number; goodsValue: number; commission: number; payout: number }>;
};

const rupees = (value: number) => `₹${Math.round(value).toLocaleString("en-IN")}`;
const METHOD_LABEL: Record<string, string> = { cash_on_delivery: "Cash on Delivery", upi_qr: "UPI", pay_after_delivery: "Pay after delivery", online_checkout: "Online" };
const shortDay = (day: string) => new Date(`${day}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

function Tile({ icon: Icon, label, value, tone = "bg-accent text-primary" }: { icon: typeof Users; label: string; value: string; tone?: string }) {
  return <div className="rounded-2xl border bg-card p-4"><span className={`grid h-9 w-9 place-items-center rounded-full ${tone}`}><Icon className="h-4 w-4" /></span><p className="mt-3 text-2xl font-semibold">{value}</p><p className="text-xs text-muted-foreground">{label}</p></div>;
}

function DaysPicker({ days, onChange }: { days: Days; onChange: (days: Days) => void }) {
  return <div className="inline-flex rounded-full border bg-card p-1 text-xs">{([7, 30, 90] as const).map(option => <button key={option} type="button" onClick={() => onChange(option)} className={`rounded-full px-3 py-1.5 font-semibold ${days === option ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>{option} days</button>)}</div>;
}

type ReportPart = "tiles" | "chart" | "products" | "payments" | "settlement";
const ALL_PARTS: ReportPart[] = ["tiles", "chart", "products", "payments", "settlement"];

function ReportBody({ report, showSettlementForAllShops, parts = ALL_PARTS }: { report: Report; showSettlementForAllShops: boolean; parts?: ReportPart[] }) {
  const show = (part: ReportPart) => parts.includes(part);
  return <>
    {show("tiles") && <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Tile icon={ShoppingBag} label={`Orders (last ${report.days} days)`} value={String(report.totals.orders)} />
      <Tile icon={IndianRupee} label="Sales" value={rupees(report.totals.sales)} />
      <Tile icon={Truck} label="Delivered" value={String(report.totals.deliveredOrders)} />
      <Tile icon={BarChart3} label="Average order" value={rupees(report.totals.averageOrderValue)} />
    </div>}
    {show("chart") && <div className="mt-5 h-60 rounded-2xl border bg-card p-3" aria-label="Daily sales chart">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={report.daily.map(row => ({ ...row, label: shortDay(row.day) }))} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" />
          <XAxis dataKey="label" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
          <YAxis tick={{ fontSize: 11 }} width={48} tickFormatter={value => `₹${value}`} />
          <Tooltip formatter={(value: number, name: string) => (name === "sales" ? [rupees(value), "Sales"] : [value, "Orders"])} labelStyle={{ fontWeight: 600 }} />
          <Bar dataKey="sales" fill="#2f7d32" radius={[6, 6, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>}
    {(show("products") || show("payments")) && <div className={`mt-5 grid gap-5 ${show("products") && show("payments") ? "lg:grid-cols-2" : ""}`}>
      {show("products") && <div className="rounded-2xl border bg-card p-4">
        <h3 className="flex items-center gap-2 text-sm font-semibold"><Package className="h-4 w-4 text-primary" />Top products</h3>
        <ol className="mt-3 space-y-1.5 text-sm">{report.topProducts.map((product, index) => <li key={product.title} className="flex justify-between gap-2"><span className="truncate">{index + 1}. {product.title} <span className="text-muted-foreground">× {product.quantity}</span></span><span className="shrink-0 font-semibold">{rupees(product.sales)}</span></li>)}{!report.topProducts.length && <li className="text-xs text-muted-foreground">No sales in this period yet.</li>}</ol>
      </div>}
      {show("payments") && <div className="rounded-2xl border bg-card p-4">
        <h3 className="flex items-center gap-2 text-sm font-semibold"><Banknote className="h-4 w-4 text-primary" />Payments</h3>
        <table className="mt-3 w-full text-sm"><thead><tr className="text-left text-xs text-muted-foreground"><th className="font-medium">Method</th><th className="font-medium">Orders</th><th className="text-right font-medium">Received</th><th className="text-right font-medium">Pending</th></tr></thead>
          <tbody>{report.payments.map(row => <tr key={row.method} className="border-t"><td className="py-1.5">{METHOD_LABEL[row.method] || row.method}</td><td>{row.orders}</td><td className="text-right font-semibold text-emerald-700">{rupees(row.paid)}</td><td className="text-right text-amber-700">{rupees(row.pending)}</td></tr>)}{!report.payments.length && <tr><td colSpan={4} className="py-2 text-xs text-muted-foreground">No payments in this period yet.</td></tr>}</tbody></table>
        <p className="mt-2 text-xs text-muted-foreground">Delivery fees collected: {rupees(report.totals.deliveryFees)} · Cancelled orders: {report.totals.cancelledOrders}</p>
      </div>}
    </div>}
    {show("settlement") && <div className="mt-5 rounded-2xl border bg-card p-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold"><Store className="h-4 w-4 text-primary" />{showSettlementForAllShops ? "Settlement by shop" : "Your settlement"}</h3>
      <p className="mt-1 text-xs text-muted-foreground">Goods value of delivered orders, minus HariCart's commission. Delivery fees are not included.</p>
      <table className="mt-3 w-full text-sm"><thead><tr className="text-left text-xs text-muted-foreground"><th className="font-medium">Shop</th><th className="font-medium">Delivered</th><th className="text-right font-medium">Goods value</th><th className="text-right font-medium">Commission</th><th className="text-right font-medium">Payout</th></tr></thead>
        <tbody>{report.settlement.map(row => <tr key={row.shopId} className="border-t"><td className="py-1.5">{row.name}</td><td>{row.deliveredOrders}</td><td className="text-right">{rupees(row.goodsValue)}</td><td className="text-right text-muted-foreground">{rupees(row.commission)} <span className="text-[10px]">({row.commissionRate}%)</span></td><td className="text-right font-semibold">{rupees(row.payout)}</td></tr>)}</tbody></table>
    </div>}
  </>;
}

export type AdminReportSection = "dashboard" | "payments" | "reports" | "fee";

/** Delivery charges (Settings): slabs, free-from amount and "first order free". */
function DeliveryFeeForm() {
  const feeRule = trpc.commerce.deliveryFee.useQuery();
  const utils = trpc.useUtils();
  const [slabs, setSlabs] = useState<Array<{ below: string; fee: string }>>([]);
  const [firstOrderFree, setFirstOrderFree] = useState(true);
  useEffect(() => {
    if (!feeRule.data) return;
    setSlabs(feeRule.data.slabs.map(slab => ({ below: String(slab.below), fee: String(slab.fee) })));
    setFirstOrderFree(feeRule.data.firstOrderFree);
  }, [feeRule.data]);
  const saveFee = trpc.admin.brand.setDeliveryFee.useMutation({
    onSuccess: data => { void utils.commerce.deliveryFee.invalidate(); toast.success(`Delivery charges saved. Free delivery from ₹${freeDeliveryFrom(data.rule)}.`); },
    onError: error => toast.error(error.message),
  });
  const clean = slabs.map(slab => ({ below: Number(slab.below), fee: Number(slab.fee) }));
  const valid = clean.length > 0 && clean.every(slab => slab.below > 0 && slab.fee >= 0 && slab.below.toString() !== "NaN");
  const preview = valid ? describeDeliveryFeeRule({ slabs: [...clean].sort((a, b) => a.below - b.below), firstOrderFree }) : [];
  const setSlab = (index: number, key: "below" | "fee", value: string) => setSlabs(current => current.map((slab, at) => at === index ? { ...slab, [key]: value.replace(/[^\d.]/g, "") } : slab));
  const submitFee = (event: FormEvent) => { event.preventDefault(); if (valid) saveFee.mutate({ slabs: clean, firstOrderFree }); };

  return <form onSubmit={submitFee} className="rounded-[1.5rem] border bg-card p-6">
    <p className="text-xs font-bold uppercase tracking-[.16em] text-primary">Delivery charges</p>
    <h2 className="mt-1 flex items-center gap-2 font-editorial text-2xl font-semibold"><Truck className="h-5 w-5 text-primary" />Delivery fee</h2>
    <p className="mt-1 text-sm text-muted-foreground">Each row: a basket <b>below</b> this amount pays this fee. Above the last row, delivery is free.</p>
    <label className="mt-4 flex items-center justify-between gap-3 rounded-xl border p-3 text-sm"><span><span className="font-semibold">First order: free delivery</span><span className="block text-xs text-muted-foreground">A customer's very first order has no delivery charge.</span></span><input type="checkbox" className="h-5 w-5 accent-emerald-600" checked={firstOrderFree} onChange={event => setFirstOrderFree(event.target.checked)} /></label>
    <div className="mt-4 space-y-2">
      {slabs.map((slab, index) => <div key={index} className="flex flex-wrap items-end gap-2">
        <label className="text-xs font-semibold text-muted-foreground">Basket below (₹)<Input value={slab.below} onChange={event => setSlab(index, "below", event.target.value)} inputMode="decimal" className="mt-1 w-28" aria-label={`Slab ${index + 1} basket below`} /></label>
        <label className="text-xs font-semibold text-muted-foreground">Delivery fee (₹)<Input value={slab.fee} onChange={event => setSlab(index, "fee", event.target.value)} inputMode="decimal" className="mt-1 w-24" aria-label={`Slab ${index + 1} fee`} /></label>
        {slabs.length > 1 && <Button type="button" variant="ghost" className="rounded-full text-rose-700" onClick={() => setSlabs(current => current.filter((_, at) => at !== index))}>Remove</Button>}
      </div>)}
      {slabs.length < MAX_DELIVERY_FEE_SLABS && <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => setSlabs(current => [...current, { below: "", fee: "" }])}>+ Add slab</Button>}
    </div>
    {preview.length > 0 && <ul className="mt-4 space-y-1 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-950">{preview.map(line => <li key={line}>{line}</li>)}</ul>}
    <Button type="submit" className="mt-4 rounded-full" disabled={saveFee.isPending || !valid}>{saveFee.isPending ? "Saving…" : "Save delivery charges"}</Button>
  </form>;
}

/**
 * Owner's dashboard pieces, one per sidebar page:
 *  dashboard → the 4 tiles + last-14-days sales chart · payments → payments & settlement ·
 *  reports → full reports & analytics · fee → delivery fee setting.
 */
export function AdminReportsPanel({ section = "reports" }: { section?: AdminReportSection }) {
  const [days, setDays] = useState<Days>(section === "dashboard" ? 7 : 30);
  const tiles = trpc.admin.analytics.tiles.useQuery(undefined, { enabled: section === "dashboard", refetchInterval: 30_000 });
  const report = trpc.admin.analytics.report.useQuery({ days }, { enabled: section !== "fee", refetchInterval: 60_000 });
  if (section === "fee") return <DeliveryFeeForm />;
  const body = report.data ? <ReportBody report={report.data as Report} showSettlementForAllShops parts={section === "dashboard" ? ["chart"] : section === "payments" ? ["payments", "settlement"] : ALL_PARTS} /> : <p className="mt-4 text-sm text-muted-foreground">Loading report…</p>;

  if (section === "dashboard") return <section>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Tile icon={ShoppingBag} label="Total orders" value={String(tiles.data?.totalOrders ?? "—")} />
      <Tile icon={IndianRupee} label="Total sales" value={tiles.data ? rupees(tiles.data.totalSales) : "—"} tone="bg-emerald-100 text-emerald-800" />
      <Tile icon={Users} label="Customers" value={String(tiles.data?.customers ?? "—")} tone="bg-sky-100 text-sky-800" />
      <Tile icon={Store} label="Active shops" value={String(tiles.data?.activeShops ?? "—")} tone="bg-amber-100 text-amber-800" />
    </div>
    <div className="mt-5 flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Sales</h3><DaysPicker days={days} onChange={setDays} /></div>
    {body}
  </section>;

  return <section className="rounded-[1.5rem] border bg-card/60 p-6">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-xs font-bold uppercase tracking-[.16em] text-primary">{section === "payments" ? "Payments & settlement" : "Reports & analytics"}</p><h2 className="mt-1 font-editorial text-2xl font-semibold">{section === "payments" ? "Money in and shop payouts" : "How the business is doing"}</h2></div><DaysPicker days={days} onChange={setDays} /></div>
    {body}
  </section>;
}

/** Shopkeeper: Sales Report for their own shop only (checked on the server). */
export function ShopSalesReportPanel() {
  const [days, setDays] = useState<Days>(7);
  const report = trpc.community.shop.salesReport.useQuery({ days }, { refetchInterval: 60_000 });
  return <section className="mt-6 rounded-[1.5rem] border bg-card/60 p-6">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-xs font-bold uppercase tracking-[.16em] text-primary">Shopkeeper</p><h2 className="mt-1 font-editorial text-2xl font-semibold">Sales report</h2></div><DaysPicker days={days} onChange={setDays} /></div>
    {report.data ? <ReportBody report={report.data as Report} showSettlementForAllShops={false} /> : <p className="mt-4 text-sm text-muted-foreground">Loading report…</p>}
  </section>;
}