/** Admin: "Shop KYC Verification", shown at the top of the Shopkeepers page. */
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { APPROVED_STATUSES, DOC_INFO, ID_TYPES, KYC_STATUS_LABELS, SHOP_CATEGORIES } from "@shared/shop-kyc";
import { useState } from "react";
import { toast } from "sonner";

const askReason = (question: string) => window.prompt(question)?.trim() || null;

export function ShopKycPanel() {
  const [filter, setFilter] = useState<"pending" | "all">("pending");
  const [openId, setOpenId] = useState<number | null>(null);
  const list = trpc.kyc.admin.list.useQuery(undefined, { refetchInterval: 30_000 });
  const rows = (list.data ?? []).filter(row => filter === "all" || row.needsReview || row.status === "approved" || row.status === "suspended");
  return <section className="rounded-[1.5rem] border bg-card p-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-semibold">Shop KYC Verification</h2>
      <div className="flex gap-2">{(["pending", "all"] as const).map(value => <Button key={value} size="sm" variant={filter === value ? "default" : "outline"} className="rounded-full" onClick={() => setFilter(value)}>{value === "pending" ? "Needs action" : "All"}</Button>)}</div></div>
    <p className="mt-1 text-xs text-muted-foreground">New shop owners register at <span className="font-semibold">/shop/register</span>.</p>
    {list.error && <p className="mt-3 text-sm text-rose-700">{list.error.message}</p>}
    {!list.isLoading && !rows.length && <p className="mt-4 text-sm text-muted-foreground">No applications here.</p>}
    <ul className="mt-3 divide-y">{rows.map(row => <li key={row.id} className="py-3">
      <button type="button" className="flex w-full flex-wrap items-center justify-between gap-2 text-left" aria-expanded={openId === row.id} onClick={() => setOpenId(openId === row.id ? null : row.id)}>
        <span className="text-sm font-semibold">{row.shopName} <span className="font-normal text-muted-foreground">· {row.shopOwnerId} · {row.phone}</span></span>
        <span className="rounded-full bg-muted px-3 py-1 text-xs font-semibold">{KYC_STATUS_LABELS[row.status]}{row.needsReview && APPROVED_STATUSES.includes(row.status) ? " · renewal to check" : ""}</span>
      </button>
      {openId === row.id && <Detail id={row.id} />}
    </li>)}</ul>
  </section>;
}

function Detail({ id }: { id: number }) {
  const utils = trpc.useUtils();
  const query = trpc.kyc.admin.get.useQuery({ id }, { refetchOnWindowFocus: false });
  const options = { onSuccess: () => { void query.refetch(); void utils.kyc.admin.list.invalidate(); void utils.admin.operations.shops.invalidate(); }, onError: (error: { message: string }) => toast.error(error.message) };
  const review = trpc.kyc.admin.reviewDocument.useMutation(options);
  const address = trpc.kyc.admin.verifyAddress.useMutation(options);
  const decide = trpc.kyc.admin.decide.useMutation(options);
  if (query.error) return <p className="mt-3 text-sm text-rose-700">{query.error.message}</p>;
  const app = query.data;
  if (!app) return <p className="mt-3 text-sm text-muted-foreground">Loading…</p>;
  const { owner, shop, bank } = app;
  const busy = review.isPending || address.isPending || decide.isPending;
  const canReview = app.status === "under_review" || APPROVED_STATUSES.includes(app.status);
  const withReason = (action: "reject" | "request_reupload" | "suspend", question: string) => { const reason = askReason(question); if (reason) decide.mutate({ id, action, reason }); };
  const info: Array<[string, string | null | undefined]> = [
    ["Full name", owner?.fullName], ["Father's name", owner?.fatherName], ["Mobile (OTP verified)", app.phone], ["WhatsApp", owner?.whatsapp], ["Email", owner?.email], ["ID type", ID_TYPES.find(item => item.key === owner?.idType)?.label],
    ["Shop", shop?.name], ["Category", SHOP_CATEGORIES.find(item => item.key === shop?.category)?.label], ["Address", shop && [shop.shopNumber, shop.building, shop.street, shop.city, shop.district, shop.state, shop.pin].join(", ")], ["Ownership", shop && (shop.ownership === "own" ? "Own" : "Rented")], ["GST registered", shop && (shop.gstRegistered ? "Yes" : "No")], ["Trade licence needed", shop && (shop.tradeLicenseRequired ? "Yes" : "No — please confirm")],
    ["Account holder", bank?.holderName], ["Bank", bank?.bankName], ["Account number", bank?.accountNumber], ["IFSC", bank?.ifsc], ["Consent", `${new Date(app.consentAt).toLocaleString("en-IN")} (${app.consentVersion})`],
  ];
  return <div className="mt-4 space-y-4 rounded-2xl border p-4">
    <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">{info.map(([label, value]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="break-words font-medium">{value || "—"}</dd></div>)}</dl>
    {shop && <div className="flex flex-wrap items-center gap-3 text-sm"><a className="text-primary underline" href={`https://www.google.com/maps?q=${shop.latitude},${shop.longitude}`} target="_blank" rel="noreferrer">Open location on Google Maps</a>
      <label className="flex items-center gap-2"><input type="checkbox" checked={app.addressVerified} disabled={busy || !canReview} onChange={event => address.mutate({ id, verified: event.target.checked })} />Shop address verified</label></div>}
    <div><h3 className="text-sm font-semibold">Documents</h3>
      {app.documents.filter(doc => doc.status !== "superseded").map(doc => <div key={doc.id} className="flex flex-wrap items-center justify-between gap-2 border-t py-2 text-sm">
        <span><a href={`/api/kyc/documents/${doc.id}`} target="_blank" rel="noreferrer" className="font-medium text-primary underline">{DOC_INFO[doc.docType].label}</a>
          <span className="block text-xs text-muted-foreground">{doc.docNumber ? `No. ${doc.docNumber} · ` : ""}{doc.expiryDate ? `expires ${doc.expiryDate} · ` : ""}uploaded {new Date(doc.uploadedAt).toLocaleDateString("en-IN")} · <strong>{doc.status.replace("_", " ")}</strong>{doc.rejectionReason ? `: ${doc.rejectionReason}` : ""}</span></span>
        {canReview && <span className="flex flex-wrap gap-1">
          {doc.status !== "approved" && <Button size="sm" disabled={busy} onClick={() => review.mutate({ documentId: doc.id, decision: "approved" })}>Approve</Button>}
          {(["rejected", "reupload_required"] as const).map(decision => <Button key={decision} size="sm" variant="outline" disabled={busy} onClick={() => { const reason = askReason(`${decision === "rejected" ? "Why reject" : "What should the owner upload again"}? (A live shop is suspended if no other valid copy exists.)`); if (reason) review.mutate({ documentId: doc.id, decision, reason }); }}>{decision === "rejected" ? "Reject" : "Re-upload"}</Button>)}
        </span>}
      </div>)}
      {!app.documents.length && <p className="text-sm text-muted-foreground">Nothing uploaded yet.</p>}
    </div>
    {app.blockers.length > 0 && <div className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900"><p className="font-semibold">Cannot go live yet:</p><ul className="list-disc pl-4">{app.blockers.map(item => <li key={item}>{item}</li>)}</ul></div>}
    <div className="flex flex-wrap gap-2">
      {app.status === "under_review" && <><Button disabled={busy || app.blockers.length > 0} onClick={() => decide.mutate({ id, action: "approve" })}>Approve registration</Button>
        <Button variant="outline" disabled={busy} onClick={() => withReason("request_reupload", "What should the owner fix or upload again?")}>Request re-upload</Button>
        <Button variant="destructive" disabled={busy} onClick={() => withReason("reject", "Why is the registration rejected?")}>Reject registration</Button></>}
      {(app.status === "approved" || app.status === "suspended") && <Button disabled={busy || app.blockers.length > 0} onClick={() => decide.mutate({ id, action: "activate" })}>Final approval: make shop LIVE</Button>}
      {(app.status === "approved" || app.status === "active") && <Button variant="destructive" disabled={busy} onClick={() => withReason("suspend", "Why suspend this shop?")}>Suspend shop</Button>}
    </div>
    <details className="text-xs"><summary className="cursor-pointer font-semibold">Verification history</summary><ul className="mt-2 space-y-1">{app.history.map(event => <li key={event.id}>{new Date(event.createdAt).toLocaleString("en-IN")} · {event.action.replace(/[_:]/g, " ")}{event.note ? ` — ${event.note}` : ""}{event.actorUserId ? ` (user ${event.actorUserId})` : " (automatic)"}</li>)}</ul></details>
  </div>;
}
