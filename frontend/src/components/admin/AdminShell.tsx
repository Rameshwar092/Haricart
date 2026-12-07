import { BrandMark } from "@/components/BrandMark";
import { NotificationBell } from "@/components/NotificationBell";
import { BarChart3, Bike, ClipboardList, CreditCard, LayoutDashboard, Package, Settings, Store, Users, type LucideIcon } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { Link } from "wouter";

/** Sidebar pages of the owner's Admin Panel (same menu as the HariCart blueprint). */
export const ADMIN_TABS = ["dashboard", "customers", "shopkeepers", "products", "orders", "delivery", "payments", "reports", "settings"] as const;
export type AdminTab = (typeof ADMIN_TABS)[number];

const TAB_INFO: Record<AdminTab, { label: string; icon: LucideIcon; title: string; intro: string }> = {
  dashboard: { label: "Dashboard", icon: LayoutDashboard, title: "Dashboard", intro: "Orders, sales, customers and shops at a glance." },
  customers: { label: "Customers", icon: Users, title: "Customers", intro: "People, roles, invitations and home-service requests." },
  shopkeepers: { label: "Shopkeepers", icon: Store, title: "Shopkeepers", intro: "Shops, their status and commission." },
  products: { label: "Products", icon: Package, title: "Products", intro: "Add items, update stock and manage categories." },
  orders: { label: "Orders", icon: ClipboardList, title: "Orders", intro: "Confirm, pack, cancel and follow every order." },
  delivery: { label: "Delivery", icon: Bike, title: "Delivery", intro: "Delivery team, assignments and the activity log." },
  payments: { label: "Payments", icon: CreditCard, title: "Payments & settlement", intro: "Money received, pending payments and shop payouts." },
  reports: { label: "Reports", icon: BarChart3, title: "Reports & analytics", intro: "Sales trend, top products and payment mix." },
  settings: { label: "Settings", icon: Settings, title: "Settings", intro: "Market on/off, delivery fee, homepage and banners." },
};

/** Page from the address bar, e.g. /admin#orders. Unknown values open the Dashboard. */
export function readAdminTab(hash = typeof window === "undefined" ? "" : window.location.hash): AdminTab {
  const value = hash.replace(/^#/, "");
  return (ADMIN_TABS as readonly string[]).includes(value) ? (value as AdminTab) : "dashboard";
}

export function AdminShell({ tab, onTab, badges, userName, children }: { tab: AdminTab; onTab: (tab: AdminTab) => void; badges: Partial<Record<AdminTab, number>>; userName: string; children: ReactNode }) {
  const info = TAB_INFO[tab];
  const mobileNav = useRef<HTMLElement>(null);
  // On phones the menu scrolls sideways: keep the open page's button in view.
  useEffect(() => { mobileNav.current?.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "center" }); }, [tab]);
  const navButton = (item: AdminTab, compact = false) => {
    const { label, icon: Icon } = TAB_INFO[item];
    const active = item === tab;
    const badge = badges[item] || 0;
    return <button key={item} type="button" onClick={() => onTab(item)} aria-current={active ? "page" : undefined}
      className={compact
        ? `flex shrink-0 items-center gap-1.5 rounded-full px-3 py-2 text-xs font-semibold ${active ? "bg-emerald-400 text-[#0b2239]" : "bg-white/10 text-white/80"}`
        : `flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${active ? "bg-emerald-400/15 text-white ring-1 ring-emerald-300/40" : "text-white/70 hover:bg-white/5 hover:text-white"}`}>
      <Icon className={compact ? "h-3.5 w-3.5" : `h-4 w-4 ${active ? "text-emerald-300" : ""}`} />
      <span className="flex-1 text-left">{label}</span>
      {badge > 0 && <span className="rounded-full bg-amber-400 px-1.5 text-[10px] font-bold text-amber-950">{badge}</span>}
    </button>;
  };

  return <div className="min-h-screen bg-[#f3f5f8] lg:grid lg:grid-cols-[240px_1fr]">
    <aside className="hidden bg-[#0b2239] text-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col">
      <div className="border-b border-white/10 px-5 py-5"><p className="text-lg font-bold">HariCart</p><p className="text-xs text-white/60">Admin Dashboard</p></div>
      <nav className="flex-1 space-y-1 overflow-y-auto p-3" aria-label="Admin menu">{ADMIN_TABS.map(item => navButton(item))}</nav>
      <div className="border-t border-white/10 p-4 text-xs text-white/60"><p className="truncate font-semibold text-white">{userName}</p><p>Owner</p><Link href="/" className="mt-2 inline-block font-semibold text-emerald-300 hover:underline">Open storefront →</Link></div>
    </aside>
    <div className="min-w-0">
      <header className="sticky top-0 z-30 border-b bg-card/95 backdrop-blur">
        <div className="flex h-16 items-center justify-between gap-3 px-4 sm:px-6"><div className="flex items-center gap-3"><span className="lg:hidden"><Link href="/"><BrandMark compact /></Link></span><div><h1 className="text-lg font-semibold leading-tight">{info.title}</h1><p className="hidden text-xs text-muted-foreground sm:block">{info.intro}</p></div></div><div className="flex items-center gap-2"><NotificationBell /><Link href="/" className="hidden rounded-full border px-3 py-1.5 text-sm font-medium sm:inline-block lg:hidden">Storefront</Link></div></div>
        <nav ref={mobileNav} className="flex gap-2 overflow-x-auto bg-[#0b2239] px-4 py-2 lg:hidden" aria-label="Admin menu">{ADMIN_TABS.map(item => navButton(item, true))}</nav>
      </header>
      <main className="space-y-0 px-4 py-6 sm:px-6 [&>*:first-child]:mt-0">{children}</main>
    </div>
  </div>;
}