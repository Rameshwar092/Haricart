import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { trpc } from "@/lib/trpc";
import { SERVICE_IDS, SERVICE_LABELS, type ServiceId } from "@shared/services";
import { toast } from "sonner";

export function ServiceTogglesPanel() {
  const utils = trpc.useUtils();
  const query = trpc.serviceToggles.disabled.useQuery();
  const save = trpc.serviceToggles.setDisabled.useMutation({
    // Move the switch immediately, and put it back if saving fails.
    onMutate: async ({ disabled }) => {
      await utils.serviceToggles.disabled.cancel();
      const previous = utils.serviceToggles.disabled.getData();
      utils.serviceToggles.disabled.setData(undefined, disabled);
      return { previous };
    },
    onError: (error, _input, context) => {
      utils.serviceToggles.disabled.setData(undefined, context?.previous);
      toast.error(error.message);
    },
    onSuccess: () => { toast.success("Services updated"); },
    onSettled: () => utils.serviceToggles.disabled.invalidate(),
  });

  const disabled: ServiceId[] = query.data ?? [];
  const busy = !query.data || save.isPending;
  const toggle = (id: ServiceId, on: boolean) =>
    save.mutate({ disabled: on ? disabled.filter(item => item !== id) : [...disabled, id] });

  return <div className="mt-6 rounded-[1.5rem] border bg-card p-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="text-xl font-semibold">Home services</h2>
        <p className="text-sm text-muted-foreground">Switch on the services customers should see.</p>
      </div>
      <div className="flex gap-2">
        <Button size="sm" variant="outline" disabled={busy} onClick={() => save.mutate({ disabled: [] })}>All on</Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => save.mutate({ disabled: [...SERVICE_IDS] })}>All off</Button>
      </div>
    </div>
    {query.isError && <p className="mt-3 text-sm text-red-600">Could not load the services. Please refresh.</p>}
    <div className="mt-4 grid gap-3 sm:grid-cols-2">
      {SERVICE_IDS.map(id => <label key={id} className="flex items-center justify-between rounded-xl bg-muted/60 p-3 text-sm font-semibold">
        {SERVICE_LABELS[id]}
        <Switch checked={!disabled.includes(id)} disabled={busy} onCheckedChange={on => toggle(id, on)} />
      </label>)}
    </div>
  </div>;
}