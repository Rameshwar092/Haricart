/** Shop Owner registration: OTP login → consent → owner, shop and bank details → documents → submit. */
import { useAuth } from "@/_core/hooks/useAuth";
import { BrandMark } from "@/components/BrandMark";
import { NotificationBell } from "@/components/NotificationBell";
import { PhoneLogin } from "@/components/PhoneLogin";
import { Button } from "@/components/ui/button";
import { OTP_RESEND_COOLDOWN_SECONDS } from "@/lib/otp-resend";
import { preparePhoto } from "@/lib/photo-upload";
import { trpc } from "@/lib/trpc";
import { usePhoneOtp } from "@/lib/use-phone-otp";
import { APPROVED_STATUSES, DOC_INFO, EDITABLE_STATUSES, expiryRule, ID_TYPES, KYC_CONSENT_TEXT, KYC_STATUS_LABELS, latestDocument, SHOP_CATEGORIES, type DocType, type IdType } from "@shared/shop-kyc";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { Link } from "wouter";

const inputClass = "h-11 w-full rounded-xl border bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-primary/30";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block space-y-1 text-xs font-semibold text-muted-foreground"><span>{label}</span>{children}</label>;
}
function Card({ title, done, children }: { title: string; done?: boolean; children: ReactNode }) {
  return <section className="rounded-2xl border bg-card p-4 sm:p-6"><h2 className="mb-4 flex items-center justify-between text-lg font-semibold">{title}{done && <span className="text-xs text-primary">Saved ✓</span>}</h2>{children}</section>;
}
const formValues = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); return Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>; };

function Login() {
  const [phone, setPhone] = useState("");
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [seconds, setSeconds] = useState(0);
  const { request, confirm, simulated } = usePhoneOtp({ onSent: () => { setSent(true); setSeconds(OTP_RESEND_COOLDOWN_SECONDS); }, onVerified: () => toast.success("Mobile number verified.") });
  useEffect(() => {
    if (seconds <= 0) return;
    const timer = window.setTimeout(() => setSeconds(seconds - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [seconds]);
  return <PhoneLogin authLoading={false} phone={phone} setPhone={value => { setPhone(value); setSent(false); setCode(""); setSeconds(0); }} otpRequested={sent} otpCode={code} setOtpCode={setCode} otpResendSeconds={seconds} otpSimulated={simulated} phoneVerified={false} requestPending={request.isPending} confirmPending={confirm.isPending} errorMessage={request.error?.message || confirm.error?.message} onRequestOtp={() => request.mutate(phone)} onConfirmOtp={() => confirm.mutate({ phone, code })} />;
}

function DocumentRow({ type, idType, latest, canUpload, onDone }: { type: DocType; idType: IdType; latest?: { status: string; rejectionReason: string | null; expiryDate: string | null; fileName: string; uploadedAt: Date }; canUpload: boolean; onDone: () => void }) {
  const info = DOC_INFO[type];
  const expiry = expiryRule(type, idType);
  const upload = trpc.kyc.owner.upload.useMutation({ onSuccess: () => { toast.success(`${info.label} uploaded`); onDone(); }, onError: error => toast.error(error.message) });
  const [reading, setReading] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const file = data.get("file") as File;
    setReading(true);
    try {
      let dataBase64: string;
      if (file.type.startsWith("image/")) dataBase64 = (await preparePhoto(file, 1600)).dataBase64;
      else {
        if (file.size > 5 * 1024 * 1024) throw new Error("File must be smaller than 5 MB.");
        dataBase64 = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(",")[1] ?? ""); reader.onerror = () => reject(new Error("Could not read the file.")); reader.readAsDataURL(file); });
      }
      await upload.mutateAsync({ docType: type, fileName: file.name, dataBase64, docNumber: String(data.get("docNumber") ?? ""), expiryDate: String(data.get("expiryDate") ?? "") });
      form.reset();
    } catch (error) {
      if (!upload.isError) toast.error(error instanceof Error ? error.message : "Upload failed.");
    } finally { setReading(false); }
  }
  const state = !latest ? "Not uploaded" : latest.status === "approved" ? "Approved" : latest.status === "pending" ? "Waiting for verification" : latest.status === "rejected" ? "Rejected" : "Re-upload required";
  return <div className="border-t py-4 first:border-t-0">
    <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold">{info.label}</p><span className={`text-xs font-semibold ${latest?.status === "approved" ? "text-primary" : latest && latest.status !== "pending" ? "text-rose-700" : "text-muted-foreground"}`}>{state}</span></div>
    {latest && <p className="mt-1 break-all text-xs text-muted-foreground">{latest.fileName} · uploaded {new Date(latest.uploadedAt).toLocaleDateString("en-IN")}{latest.expiryDate ? ` · expires ${latest.expiryDate}` : ""}</p>}
    {latest?.rejectionReason && <p className="mt-1 text-xs text-rose-700">Reason: {latest.rejectionReason}</p>}
    {canUpload && <form onSubmit={submit} className="mt-2 grid gap-2 sm:grid-cols-2">
      <input required type="file" name="file" accept={info.imageOnly ? "image/jpeg,image/png" : "application/pdf,image/jpeg,image/png"} className="text-xs sm:col-span-2" />
      {info.number && <input required name="docNumber" placeholder={info.number} className={inputClass} />}
      {expiry && <Field label="Expiry date"><input type="date" name="expiryDate" required={expiry === "required"} className={inputClass} /></Field>}
      <Button type="submit" variant="outline" className="rounded-xl sm:col-span-2" disabled={reading || upload.isPending}>{reading || upload.isPending ? "Uploading…" : latest ? "Upload new copy" : "Upload"}</Button>
    </form>}
  </div>;
}

export default function ShopRegister() {
  const { user, isAuthenticated, loading } = useAuth();
  const mine = trpc.kyc.owner.mine.useQuery(undefined, { enabled: isAuthenticated });
  const refresh = () => void mine.refetch();
  const onError = (error: { message: string }) => toast.error(error.message);
  const onSuccess = () => { toast.success("Saved"); refresh(); };
  const start = trpc.kyc.owner.start.useMutation({ onSuccess: refresh, onError });
  const saveOwner = trpc.kyc.owner.saveOwner.useMutation({ onSuccess, onError });
  const saveShop = trpc.kyc.owner.saveShop.useMutation({ onSuccess, onError });
  const saveBank = trpc.kyc.owner.saveBank.useMutation({ onSuccess, onError });
  const submit = trpc.kyc.owner.submit.useMutation({ onSuccess: () => { toast.success("Submitted for verification"); refresh(); }, onError });
  const app = mine.data?.application;
  const [location, setLocation] = useState<{ latitude: number; longitude: number } | null>(null);
  const [consent, setConsent] = useState(false);

  if (!loading && !isAuthenticated) return <Login />;
  const shell = (children: ReactNode) => <div className="min-h-screen bg-[#f7f4eb]"><header className="border-b bg-card"><div className="container flex h-16 items-center justify-between"><Link href="/"><BrandMark /></Link><NotificationBell /></div></header><main className="container max-w-2xl space-y-4 py-6">{children}</main></div>;
  if (loading || mine.isLoading) return shell(<p className="text-sm text-muted-foreground">Loading…</p>);
  if (mine.error) return shell(<p className="text-sm text-rose-700">{mine.error.message}</p>);
  if (user?.role === "admin" || user?.role === "delivery_boy") return shell(<Card title="Shop registration"><p className="text-sm">This account is a {user.role === "admin" ? "HariCartX admin" : "delivery partner"}. Log out and register the shop with the shop owner's own mobile number.</p></Card>);
  if (!mine.data?.available) return shell(<Card title="Shop registration"><p className="text-sm">Shop registration is not open yet. Please check back soon.</p></Card>);
  if (!app) return shell(<Card title="Register your shop">
    <p className="text-sm">Mobile: <strong>{mine.data.verifiedPhone ?? "not verified"}</strong> {mine.data.verifiedPhone && "· OTP verified ✓"}</p>
    <label className="mt-4 flex items-start gap-3 text-sm leading-6"><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} className="mt-1.5" /><span>{KYC_CONSENT_TEXT} <Link href="/privacy" className="underline">Privacy Policy</Link></span></label>
    <Button className="mt-4 w-full rounded-full" disabled={!consent || start.isPending} onClick={() => start.mutate({ consent: true })}>Agree and start</Button>
  </Card>);

  const editable = EDITABLE_STATUSES.includes(app.status);
  const renewing = APPROVED_STATUSES.includes(app.status);
  const point = location ?? (app.shop ? { latitude: app.shop.latitude, longitude: app.shop.longitude } : null);
  const shopFields: Array<[string, string]> = [["name", "Shop name"], ["shopNumber", "House / shop number"], ["building", "Building name"], ["street", "Street / locality"], ["city", "City"], ["district", "District"], ["state", "State"], ["pin", "PIN code"]];

  return shell(<>
    <section className="rounded-2xl bg-[#122319] p-5 text-white"><p className="text-xs text-emerald-200">Shop Owner ID {app.shopOwnerId}</p><h1 className="mt-1 text-2xl font-bold">{KYC_STATUS_LABELS[app.status]}</h1>{app.statusReason && <p className="mt-2 text-sm text-amber-200">{app.statusReason}</p>}{app.status === "approved" && <p className="mt-2 text-sm">Approved. HariCartX will switch your shop on.</p>}{renewing && <Link href="/shop" className="mt-3 inline-block text-sm underline">Open Shop Partner Dashboard</Link>}</section>

    {editable && <>
      <Card title="1. Your details" done={Boolean(app.owner)}>
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={event => { const v = formValues(event); saveOwner.mutate({ fullName: v.fullName, fatherName: v.fatherName, whatsapp: v.whatsapp, email: v.email, idType: v.idType as IdType }); }}>
          <Field label="Full name"><input name="fullName" required defaultValue={app.owner?.fullName} className={inputClass} /></Field>
          <Field label="Father's name (optional)"><input name="fatherName" defaultValue={app.owner?.fatherName} className={inputClass} /></Field>
          <Field label="Mobile number (verified)"><input value={mine.data.verifiedPhone ?? ""} readOnly className={inputClass} /></Field>
          <Field label="WhatsApp number"><input name="whatsapp" required type="tel" defaultValue={app.owner?.whatsapp ?? mine.data.verifiedPhone ?? ""} className={inputClass} /></Field>
          <Field label="Email (optional)"><input name="email" type="email" defaultValue={app.owner?.email} className={inputClass} /></Field>
          <Field label="Identity document type"><select name="idType" defaultValue={app.owner?.idType ?? "voter_id"} className={inputClass}>{ID_TYPES.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}</select></Field>
          <Button type="submit" className="rounded-full sm:col-span-2" disabled={saveOwner.isPending}>Save details</Button>
        </form>
      </Card>
      <Card title="2. Shop details" done={Boolean(app.shop)}>
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={event => {
          const v = formValues(event);
          if (!point) { toast.error("Add the shop location."); return; }
          saveShop.mutate({ name: v.name, category: v.category as never, shopNumber: v.shopNumber, building: v.building, street: v.street, city: v.city, district: v.district, state: v.state, pin: v.pin, ...point, ownership: v.ownership as "own" | "rented", gstRegistered: v.gstRegistered === "yes", tradeLicenseRequired: v.tradeLicenseRequired === "yes" });
        }}>
          {shopFields.map(([name, label]) => <Field key={name} label={label}><input name={name} required inputMode={name === "pin" ? "numeric" : undefined} defaultValue={String((app.shop as Record<string, unknown> | null)?.[name] ?? "")} className={inputClass} /></Field>)}
          <Field label="Shop category"><select name="category" defaultValue={app.shop?.category ?? "vegetables"} className={inputClass}>{SHOP_CATEGORIES.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}</select></Field>
          <Field label="Shop ownership"><select name="ownership" defaultValue={app.shop?.ownership ?? "rented"} className={inputClass}><option value="own">Own</option><option value="rented">Rented</option></select></Field>
          <Field label="Registered for GST?"><select name="gstRegistered" defaultValue={app.shop?.gstRegistered ? "yes" : "no"} className={inputClass}><option value="no">No</option><option value="yes">Yes</option></select></Field>
          <Field label="Does your area require a trade licence?"><select name="tradeLicenseRequired" defaultValue={app.shop && !app.shop.tradeLicenseRequired ? "no" : "yes"} className={inputClass}><option value="yes">Yes</option><option value="no">No</option></select></Field>
          <div className="sm:col-span-2">
            <Button type="button" variant="outline" className="w-full rounded-xl" onClick={() => navigator.geolocation.getCurrentPosition(position => setLocation({ latitude: position.coords.latitude, longitude: position.coords.longitude }), () => toast.error("Allow location access, and stand at the shop."), { enableHighAccuracy: true, timeout: 15_000 })}>Use my current location (stand at the shop)</Button>
            {point && <a href={`https://www.google.com/maps?q=${point.latitude},${point.longitude}`} target="_blank" rel="noreferrer" className="mt-2 block text-xs text-primary underline">Location saved — check it on Google Maps</a>}
          </div>
          <Button type="submit" className="rounded-full sm:col-span-2" disabled={saveShop.isPending}>Save shop</Button>
        </form>
      </Card>
      <Card title="3. Bank account for settlements" done={Boolean(app.bank)}>
        {app.bank && <p className="mb-3 text-xs text-muted-foreground">Saved: {app.bank.holderName}, {app.bank.bankName}, account {app.bank.accountMasked}, {app.bank.ifsc}. Fill all fields to change it.</p>}
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={event => { const v = formValues(event); saveBank.mutate({ holderName: v.holderName, bankName: v.bankName, accountNumber: v.accountNumber, ifsc: v.ifsc }); }}>
          <Field label="Account holder name"><input name="holderName" required className={inputClass} /></Field>
          <Field label="Bank name"><input name="bankName" required className={inputClass} /></Field>
          <Field label="Account number"><input name="accountNumber" required inputMode="numeric" autoComplete="off" className={inputClass} /></Field>
          <Field label="IFSC code"><input name="ifsc" required autoCapitalize="characters" className={inputClass} /></Field>
          <Button type="submit" className="rounded-full sm:col-span-2" disabled={saveBank.isPending}>Save bank details</Button>
        </form>
      </Card>
    </>}

    {app.owner && app.shop ? <Card title="4. Documents">
      <p className="mb-2 text-xs text-muted-foreground">PDF, JPG or PNG, up to 5 MB. Only documents that apply to your shop are listed.</p>
      {app.required.map(type => <DocumentRow key={type} type={type} idType={app.owner!.idType} latest={latestDocument(app.documents, type)} canUpload={editable || renewing} onDone={refresh} />)}
    </Card> : editable && <Card title="4. Documents"><p className="text-sm text-muted-foreground">Save your details and shop first. The documents you need will appear here.</p></Card>}

    {editable && <Button className="h-12 w-full rounded-full" disabled={submit.isPending || !app.bank || !app.required.length || app.missing.length > 0} onClick={() => submit.mutate()}>Submit for verification</Button>}
  </>);
}
