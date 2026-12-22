import { RiderLogo } from "@/components/RiderLogo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { OTP_RESEND_COOLDOWN_SECONDS } from "@/lib/otp-resend";
import { preparePhoto, type PreparedPhoto } from "@/lib/photo-upload";
import { trpc } from "@/lib/trpc";
import { LegalLinks } from "@/pages/LegalPage";
import { VEHICLE_LABEL, VEHICLE_TYPES, vehicleNeedsLicence, type VehicleType } from "@shared/rider";
import { Camera, CheckCircle2, Clock, ShieldAlert } from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
import { toast } from "sonner";
import { Link, useRoute } from "wouter";

type Details = { phone: string; fullName: string; vehicleType: VehicleType | ""; licenceNumber: string; vehicleNumber: string; address: string; emergencyContactPhone: string };

function Frame({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen bg-[linear-gradient(180deg,#e7f5ec_0%,#f7fbf8_60%,#ffffff_100%)] px-4 py-6">
    <div className="mx-auto w-full max-w-md">
      <div className="mb-5 flex justify-center"><RiderLogo size={56} withText /></div>
      {children}
      <p className="mt-6 text-center text-xs text-muted-foreground"><LegalLinks /></p>
    </div>
  </div>;
}

function Label({ en, hi, children }: { en: string; hi: string; children: React.ReactNode }) {
  return <label className="block"><span className="mb-1 block text-xs font-semibold text-emerald-950">{en} <span className="font-normal text-muted-foreground">/ {hi}</span></span>{children}</label>;
}

/**
 * Rider self-registration from the link the owner shares (WhatsApp / SMS).
 * Step 1: details and photo. Step 2: mobile OTP, checked on the server with the submission.
 * The account is created as Pending — no orders and no login until the owner approves it.
 */
export default function RiderRegister() {
  const [, params] = useRoute("/rider/register/:token");
  const token = params?.token || "";
  const invite = trpc.rider.inviteInfo.useQuery({ token }, { enabled: /^[a-f0-9]{32,64}$/.test(token), retry: false });
  const [step, setStep] = useState<"details" | "otp" | "done">("details");
  const [details, setDetails] = useState<Details>({ phone: "", fullName: "", vehicleType: "", licenceNumber: "", vehicleNumber: "", address: "", emergencyContactPhone: "" });
  const [photo, setPhoto] = useState<PreparedPhoto | null>(null);
  const [code, setCode] = useState("");
  const [simulated, setSimulated] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const requestOtp = trpc.community.resident.requestOtp.useMutation({
    onSuccess: data => { setSimulated(Boolean((data as { simulated?: boolean }).simulated)); setStep("otp"); setCooldown(OTP_RESEND_COOLDOWN_SECONDS); setError(null); toast.success("OTP sent to your mobile number."); },
    onError: err => setError(err.message),
  });
  const checkPhone = trpc.rider.checkPhone.useMutation({
    onSuccess: () => requestOtp.mutate({ phone: details.phone }),
    onError: err => setError(err.message),
  });
  const register = trpc.rider.register.useMutation({
    onSuccess: () => { setStep("done"); setError(null); },
    onError: err => setError(err.message),
  });
  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => setCooldown(seconds => Math.max(0, seconds - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const set = (key: keyof Details, value: string) => { setDetails(current => ({ ...current, [key]: value })); setError(null); };
  const needsLicence = details.vehicleType !== "" && vehicleNeedsLicence(details.vehicleType);

  const checkDetails = (event: FormEvent) => {
    event.preventDefault();
    if (!photo) { setError("Add your profile photo. / अपनी फोटो लगाएं।"); return; }
    if (!details.vehicleType) { setError("Choose your vehicle. / वाहन चुनें।"); return; }
    if (needsLicence && (!details.licenceNumber.trim() || !details.vehicleNumber.trim())) { setError("Driving licence number and vehicle number are required for motorcycle / scooty."); return; }
    if (details.address.trim().length < 10) { setError("Enter your complete address (house, street, area, city). / पूरा पता लिखें।"); return; }
    const digits = (value: string) => value.replace(/\D/g, "").slice(-10);
    if (details.emergencyContactPhone.trim() && digits(details.emergencyContactPhone) === digits(details.phone)) { setError("The other number must be different from your mobile number, or leave it empty."); return; }
    checkPhone.mutate({ token, phone: details.phone });
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!photo || !details.vehicleType) return;
    register.mutate({
      token, phone: details.phone, code, fullName: details.fullName,
      photo: { mimeType: photo.mimeType, dataBase64: photo.dataBase64 },
      vehicleType: details.vehicleType,
      licenceNumber: needsLicence ? details.licenceNumber : undefined,
      vehicleNumber: needsLicence ? details.vehicleNumber : details.vehicleNumber || undefined,
      address: details.address, emergencyContactPhone: details.emergencyContactPhone.trim() || undefined,
    });
  };

  if (invite.isLoading) return <Frame><p className="py-16 text-center text-muted-foreground">Checking your link…</p></Frame>;
  if (!invite.data?.valid) return <Frame><div className="rounded-[1.5rem] border bg-card p-6 text-center"><ShieldAlert className="mx-auto h-10 w-10 text-rose-600" /><h1 className="mt-3 text-xl font-semibold">This registration link is not valid</h1><p className="mt-2 text-sm text-muted-foreground">It may have expired or been cancelled. Please ask the HariCart owner for a new link. / कृपया नया लिंक माँगें।</p></div></Frame>;

  if (step === "done") return <Frame><div className="rounded-[1.5rem] border-2 border-amber-300 bg-amber-50 p-6 text-center">
    <Clock className="mx-auto h-12 w-12 text-amber-600" />
    <h1 className="mt-3 text-xl font-bold text-amber-950">Your Registration is Pending Admin Verification</h1>
    <p className="mt-1 font-medium text-amber-900">आपका रजिस्ट्रेशन एडमिन की जाँच के लिए लंबित है।</p>
    <p className="mt-3 text-sm text-amber-900/80">The owner will check your details. After approval you can log in with your mobile number and start taking orders.</p>
    <Link href="/delivery"><Button className="mt-5 rounded-full bg-emerald-600 hover:bg-emerald-700">Go to Rider Login</Button></Link>
  </div></Frame>;

  return <Frame>
    <div className="rounded-[1.5rem] border bg-card p-5 shadow-sm">
      <h1 className="text-2xl font-bold text-emerald-950">Rider Registration</h1>
      <p className="text-sm text-emerald-800">राइडर रजिस्ट्रेशन</p>
      <ol className="mt-3 flex gap-2 text-[11px] font-semibold">
        <li className={`flex-1 rounded-full px-3 py-1 text-center ${step === "details" ? "bg-emerald-600 text-white" : "bg-emerald-100 text-emerald-800"}`}>1. Details / विवरण</li>
        <li className={`flex-1 rounded-full px-3 py-1 text-center ${step === "otp" ? "bg-emerald-600 text-white" : "bg-muted text-muted-foreground"}`}>2. OTP</li>
      </ol>

      {step === "details" && <form className="mt-4 space-y-3" onSubmit={checkDetails}>
        <div className="flex items-center gap-3">
          <label className="relative grid h-20 w-20 shrink-0 cursor-pointer place-items-center overflow-hidden rounded-2xl border-2 border-dashed border-emerald-300 bg-emerald-50 text-emerald-700">
            {photo ? <img src={photo.previewUrl} alt="Your photo" className="h-full w-full object-cover" /> : <Camera className="h-7 w-7" />}
            <input type="file" accept="image/*" capture="user" className="sr-only" aria-label="Profile photo" onChange={async event => { const file = event.target.files?.[0]; event.target.value = ""; if (!file) return; try { setPhoto(await preparePhoto(file, 800)); setError(null); } catch (err) { setError(err instanceof Error ? err.message : "Could not read the photo."); } }} />
          </label>
          <p className="text-xs text-muted-foreground"><span className="block font-semibold text-emerald-950">Profile photo / प्रोफ़ाइल फोटो</span>A clear photo of your face. Tap the box to take it.</p>
        </div>
        <Label en="Full name" hi="पूरा नाम"><Input value={details.fullName} onChange={event => set("fullName", event.target.value)} autoComplete="name" required minLength={2} /></Label>
        <Label en="Mobile number" hi="मोबाइल नंबर"><Input value={details.phone} onChange={event => set("phone", event.target.value)} inputMode="tel" autoComplete="tel" placeholder="10-digit mobile" required /><span className="mt-1 block text-[11px] text-muted-foreground">OTP will come on this number. It is also used to call you. / इसी नंबर पर OTP आएगा।</span></Label>
        <fieldset>
          <legend className="mb-1 block text-xs font-semibold text-emerald-950">Vehicle type <span className="font-normal text-muted-foreground">/ वाहन का प्रकार</span></legend>
          <div className="grid grid-cols-2 gap-2">{VEHICLE_TYPES.map(type => <button key={type} type="button" aria-pressed={details.vehicleType === type} onClick={() => set("vehicleType", type)} className={`rounded-xl border px-3 py-2.5 text-left text-xs font-semibold ${details.vehicleType === type ? "border-emerald-600 bg-emerald-50 text-emerald-900 ring-2 ring-emerald-200" : "bg-white"}`}>{VEHICLE_LABEL[type]}</button>)}</div>
        </fieldset>
        {needsLicence && <>
          <Label en="Driving licence number" hi="ड्राइविंग लाइसेंस नंबर"><Input value={details.licenceNumber} onChange={event => set("licenceNumber", event.target.value.toUpperCase())} placeholder="e.g. UP32 20190012345" required /></Label>
          <Label en="Vehicle registration number" hi="गाड़ी का नंबर"><Input value={details.vehicleNumber} onChange={event => set("vehicleNumber", event.target.value.toUpperCase())} placeholder="e.g. UP32 AB 1234" required /></Label>
        </>}
        <Label en="Complete address" hi="पूरा पता"><textarea value={details.address} onChange={event => set("address", event.target.value)} rows={3} required className="w-full rounded-md border bg-background px-3 py-2 text-sm" placeholder="House, street, area, city, PIN" /></Label>
        <Label en="Other mobile number (optional)" hi="दूसरा मोबाइल नंबर (वैकल्पिक)"><Input value={details.emergencyContactPhone} onChange={event => set("emergencyContactPhone", event.target.value)} inputMode="tel" placeholder="Family / emergency number" /><span className="mt-1 block text-[11px] text-muted-foreground">Leave empty if you don't have one. / न हो तो खाली छोड़ दें।</span></Label>
        {error && <p role="alert" className="flex gap-2 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-800"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />{error}</p>}
        <Button type="submit" className="h-12 w-full rounded-full bg-emerald-600 text-base hover:bg-emerald-700" disabled={checkPhone.isPending || requestOtp.isPending}>{checkPhone.isPending || requestOtp.isPending ? "Sending OTP…" : "Continue · Send OTP"}</Button>
      </form>}

      {step === "otp" && <form className="mt-4 space-y-3" onSubmit={submit}>
        <p className="text-sm">Enter the OTP sent to <b>{details.phone}</b>. / अपने मोबाइल पर आया OTP डालें।</p>
        <Input value={code} onChange={event => { setCode(event.target.value.replace(/\D/g, "").slice(0, 6)); setError(null); }} inputMode="numeric" autoComplete="one-time-code" placeholder={simulated ? "Test mode: 1234" : "6-digit OTP"} aria-label="OTP code" className="h-12 text-center text-xl tracking-[.4em]" autoFocus required />
        {error && <p role="alert" className="flex gap-2 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-800"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />{error}</p>}
        <Button type="submit" className="h-12 w-full rounded-full bg-emerald-600 text-base hover:bg-emerald-700" disabled={register.isPending || code.length < 4}>{register.isPending ? "Submitting…" : <><CheckCircle2 className="mr-1.5 h-5 w-5" />Verify & submit registration</>}</Button>
        <div className="flex justify-between">
          <Button type="button" variant="ghost" className="rounded-full text-xs" onClick={() => { setStep("details"); setCode(""); }}>← Edit details</Button>
          <Button type="button" variant="ghost" className="rounded-full text-xs" disabled={cooldown > 0 || requestOtp.isPending} onClick={() => requestOtp.mutate({ phone: details.phone })}>{cooldown > 0 ? `Resend in ${cooldown}s` : "Resend OTP"}</Button>
        </div>
      </form>}
    </div>
    <p className="mt-4 text-center text-xs text-muted-foreground">Already registered? <Link href="/delivery" className="font-semibold text-emerald-700">Rider Login</Link></p>
  </Frame>;
}