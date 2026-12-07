import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { validateDeliveryAddress, type DeliveryAddress } from "@shared/delivery-address";
import { MapPin } from "lucide-react";
import { FormEvent, useState } from "react";
import { toast } from "sonner";

type SavedProfile = { fullName?: string | null; houseNumber?: string | null; flatNumber?: string | null; society?: string | null; blockNumber?: string | null; area?: string | null; pinCode?: string | null; fullAddress?: string | null } | null | undefined;

const FIELDS: Array<{ key: keyof DeliveryAddress; label: string; placeholder: string; autoComplete: string; half?: boolean; inputMode?: "numeric" | "text" }> = [
  { key: "fullName", label: "Name", placeholder: "Your full name", autoComplete: "name" },
  { key: "houseNumber", label: "House No.", placeholder: "e.g. 12", autoComplete: "address-line1", half: true },
  { key: "flatNumber", label: "Flat No.", placeholder: "e.g. 1204", autoComplete: "address-line2", half: true },
  { key: "society", label: "Block / Society", placeholder: "e.g. B Block, GreenGate Residences", autoComplete: "address-line2" },
  { key: "area", label: "Area / Locality", placeholder: "e.g. Gomti Nagar", autoComplete: "address-level3", half: true },
  { key: "pinCode", label: "PIN Code", placeholder: "6 digits", autoComplete: "postal-code", half: true, inputMode: "numeric" },
];

/**
 * Delivery address form (blueprint): Name, House No., Flat No., Block/Society, Area/Locality, PIN Code, Full Address.
 * Shown in the basket at the first order, and in Profile to change it later. The server checks it again.
 */
export function DeliveryAddressForm({ profile, onSaved, submitLabel = "Save address", onCancel }: { profile: SavedProfile; onSaved?: () => void; submitLabel?: string; onCancel?: () => void }) {
  const utils = trpc.useUtils();
  const [values, setValues] = useState<DeliveryAddress>({
    fullName: profile?.fullName || "",
    houseNumber: profile?.houseNumber || "",
    flatNumber: profile?.flatNumber || "",
    society: profile?.society || profile?.blockNumber || "",
    area: profile?.area || "",
    pinCode: profile?.pinCode || "",
    fullAddress: profile?.fullAddress || "",
  });
  const [error, setError] = useState<{ field: keyof DeliveryAddress; message: string } | null>(null);
  const save = trpc.community.resident.saveDeliveryAddress.useMutation({
    onSuccess: async () => { await utils.community.resident.me.invalidate(); toast.success("Address saved"); onSaved?.(); },
    onError: err => toast.error(err.message),
  });
  const set = (key: keyof DeliveryAddress, value: string) => { setValues(current => ({ ...current, [key]: key === "pinCode" ? value.replace(/\D/g, "").slice(0, 6) : value })); if (error?.field === key) setError(null); };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const checked = validateDeliveryAddress(values);
    if (!checked.ok) { setError({ field: checked.field, message: checked.message }); return; }
    save.mutate(checked.value);
  };
  const inputClass = (key: keyof DeliveryAddress) => `h-10 w-full rounded-xl border bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-primary/30 ${error?.field === key ? "border-rose-400" : ""}`;

  return <form onSubmit={submit} className="space-y-3" aria-label="Delivery address">
    <p className="flex items-center gap-2 text-sm font-semibold"><MapPin className="h-4 w-4 text-primary" />Delivery address</p>
    <div className="grid grid-cols-2 gap-2">
      {FIELDS.map(field => <label key={field.key} className={field.half ? "col-span-1" : "col-span-2"}>
        <span className="mb-1 block text-[11px] font-semibold text-muted-foreground">{field.label}</span>
        <input value={values[field.key]} onChange={event => set(field.key, event.target.value)} placeholder={field.placeholder} autoComplete={field.autoComplete} inputMode={field.inputMode} aria-invalid={error?.field === field.key} className={inputClass(field.key)} />
      </label>)}
      <label className="col-span-2">
        <span className="mb-1 block text-[11px] font-semibold text-muted-foreground">Full address</span>
        <textarea value={values.fullAddress} onChange={event => set("fullAddress", event.target.value)} placeholder="Building, street, landmark" autoComplete="street-address" rows={2} aria-invalid={error?.field === "fullAddress"} className={`${inputClass("fullAddress")} h-auto py-2`} />
      </label>
    </div>
    <p className="text-[11px] text-muted-foreground">Fill either House No. or Flat No. (or both).</p>
    {error && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{error.message}</p>}
    <div className="flex gap-2">
      {onCancel && <Button type="button" variant="outline" className="h-11 flex-1 rounded-full" onClick={onCancel}>Cancel</Button>}
      <Button type="submit" className="h-11 flex-[1.6] rounded-full" disabled={save.isPending}>{save.isPending ? "Saving…" : submitLabel}</Button>
    </div>
  </form>;
}