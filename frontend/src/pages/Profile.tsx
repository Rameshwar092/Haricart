import { useAuth } from "@/_core/hooks/useAuth";
import { BrandMark } from "@/components/BrandMark";
import { DeliveryAddressForm } from "@/components/DeliveryAddressForm";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { formatDeliveryAddress, hasCompleteDeliveryAddress } from "@shared/delivery-address";
import { ArrowLeft, ChevronRight, FileText, LogOut, MapPin, PackageCheck, Phone, ShieldCheck, Trash2, Truck, UserCircle } from "lucide-react";
import { useState } from "react";
import { Link, Redirect } from "wouter";

/** Customer Profile (blueprint "Profile" screen): name, mobile, delivery address, orders and account links. */
export default function Profile() {
  const { user, isAuthenticated, loading, logout } = useAuth();
  const resident = trpc.community.resident.me.useQuery(undefined, { enabled: isAuthenticated });
  const orders = trpc.community.orders.mine.useQuery(undefined, { enabled: isAuthenticated });
  const [editing, setEditing] = useState(false);

  if (loading) return <p className="p-10 text-center text-muted-foreground">Loading…</p>;
  if (!isAuthenticated) return <Redirect to="/" />;
  if (user?.role === "delivery_boy") return <Redirect to="/delivery" />;

  const profile = resident.data;
  const hasAddress = hasCompleteDeliveryAddress(profile);
  const activeOrder = (orders.data || []).find(order => order.status !== "delivered" && order.status !== "cancelled");
  const name = profile?.fullName || user?.name || "HariCart customer";
  const links = [
    { href: "/orders", label: "My orders", detail: `${orders.data?.length ?? 0} order${orders.data?.length === 1 ? "" : "s"}`, icon: PackageCheck },
    ...(activeOrder ? [{ href: `/track/${activeOrder.id}`, label: "Track current order", detail: activeOrder.orderNumber, icon: Truck }] : []),
    { href: "/privacy", label: "Privacy Policy", detail: "", icon: ShieldCheck },
    { href: "/terms", label: "Terms & Conditions", detail: "", icon: FileText },
    { href: "/delete-account", label: "Delete my account", detail: "", icon: Trash2 },
  ];

  return <div className="min-h-screen bg-[#f7f4eb]">
    <header className="sticky top-0 z-30 border-b bg-card/95 backdrop-blur"><div className="container flex h-16 items-center justify-between"><Link href="/"><BrandMark compact /></Link><Link href="/"><Button variant="outline" size="sm" className="rounded-full"><ArrowLeft className="mr-1.5 h-4 w-4" />Shop</Button></Link></div></header>
    <main className="container max-w-xl space-y-5 py-6">
      <section className="flex items-center gap-4 rounded-[1.5rem] bg-[#122319] p-5 text-white">
        <span className="grid h-14 w-14 place-items-center rounded-full bg-emerald-400 text-2xl font-bold text-emerald-950">{name.trim().charAt(0).toUpperCase() || <UserCircle />}</span>
        <div className="min-w-0"><h1 className="truncate font-editorial text-2xl font-semibold">{name}</h1><p className="mt-0.5 flex items-center gap-1.5 text-sm text-white/75"><Phone className="h-3.5 w-3.5" />{profile?.phone || "—"}</p></div>
      </section>

      <section className="rounded-[1.5rem] border bg-card p-5">
        {editing || !hasAddress ? <>
          {!hasAddress && <p className="mb-3 text-sm text-muted-foreground">Add your delivery address now, or we will ask for it at your first order.</p>}
          <DeliveryAddressForm profile={profile} onSaved={() => setEditing(false)} onCancel={hasAddress ? () => setEditing(false) : undefined} />
        </> : <div className="flex items-start justify-between gap-3">
          <div><p className="flex items-center gap-2 text-sm font-semibold"><MapPin className="h-4 w-4 text-primary" />Delivery address</p><p className="mt-2 text-sm leading-6">{formatDeliveryAddress(profile)}</p></div>
          <Button variant="outline" size="sm" className="shrink-0 rounded-full" onClick={() => setEditing(true)}>Edit</Button>
        </div>}
      </section>

      <nav className="divide-y overflow-hidden rounded-[1.5rem] border bg-card">
        {links.map(link => <Link key={link.href} href={link.href} className="flex items-center gap-3 px-5 py-4 hover:bg-muted/50"><link.icon className="h-5 w-5 text-primary" /><span className="flex-1 font-medium">{link.label}</span>{link.detail && <span className="text-xs text-muted-foreground">{link.detail}</span>}<ChevronRight className="h-4 w-4 text-muted-foreground" /></Link>)}
      </nav>

      <Button variant="outline" className="h-11 w-full rounded-full text-rose-700" onClick={() => void logout()}><LogOut className="mr-2 h-4 w-4" />Log out</Button>
    </main>
  </div>;
}