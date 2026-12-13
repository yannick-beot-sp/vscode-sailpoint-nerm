<script lang="ts">
  import { toast } from "svelte-sonner";
  import { Trash2, ShieldCheck, ListPlus, Plus, X } from "lucide-svelte";
  import * as Dialog from "$lib/components/ui/dialog/index.js";
  import { Button } from "$lib/components/ui/button/index.js";
  import { Label } from "$lib/components/ui/label";
  import Select from "$lib/components/simple-select/select.svelte";
  import Autocomplete from "$lib/components/combobox/combobox.svelte";
  import ErrorAlert from "$lib/components/error-alert/error-alert.svelte";
  import type { Item } from "$lib/components/Item";
  import { compare } from "$lib/utils/stringUtils";
  import type { Client } from "src/services/Client";
  import { Status, type Profile } from "src/model/Profile";
  import type { AttributeWithOptions } from "src/model/Attribute";
  import ProfileInput from "./profile-input.svelte";
  import { runBulk, type BulkFailure } from "./bulk";

  interface Props {
    /** Selected profiles (matching the current filters) */
    rows: Profile[];
    client: Client;
    attributes: AttributeWithOptions[];
    /** Called with the updated profiles (after successful updates) */
    onUpdated: (profiles: Profile[]) => void;
    /** Called with the ids of the deleted profiles */
    onDeleted: (ids: string[]) => void;
    clearSelection: () => void;
  }

  let { rows, client, attributes, onUpdated, onDeleted, clearSelection }: Props =
    $props();

  type Action = "delete" | "status" | "attributes";
  let action = $state<Action | undefined>(undefined);
  let open = $state(false);

  let running = $state(false);
  let done = $state(0);
  let total = $state(0);
  let failures = $state<BulkFailure<Profile>[]>([]);
  let errorMessage = $state("");

  // Status
  let newStatus = $state<string>(Status.Active);

  // Attributes: ordered list of uid -> value to set
  let selectedAttribute = $state<string>();
  let attributeValues = $state<Record<string, string>>({});
  let attributeUids = $state<string[]>([]);
  // Input elements, by attribute uid. The value is read at submission time because
  // some inputs (e.g. the date picker) update their value after emitting the change event
  const inputs = new Map<string, HTMLElement>();

  const attributeItems: Item[] = $derived(
    attributes
      .filter((x) => !attributeUids.includes(x.uid))
      .map((x) => ({ label: `${x.label} (${x.uid})`, value: x.uid }))
      .sort((a, b) => compare(a.label, b.label))
  );

  function label(uid: string) {
    return attributes.find((x) => x.uid === uid)?.label ?? uid;
  }

  function addAttribute() {
    if (!selectedAttribute) return;
    attributeUids = [...attributeUids, selectedAttribute];
    attributeValues[selectedAttribute] = "";
    selectedAttribute = undefined;
  }

  function removeAttribute(uid: string) {
    attributeUids = attributeUids.filter((x) => x !== uid);
    delete attributeValues[uid];
    inputs.delete(uid);
  }

  function start(a: Action) {
    action = a;
    failures = [];
    errorMessage = "";
    done = 0;
    total = 0;
    running = false;
    newStatus = Status.Active;
    selectedAttribute = undefined;
    attributeUids = [];
    attributeValues = {};
    inputs.clear();
    open = true;
  }

  const canSubmit = $derived(
    !running &&
      rows.length > 0 &&
      (action === "delete" ||
        action === "status" ||
        (action === "attributes" && attributeUids.length > 0))
  );

  function currentValue(uid: string): string {
    const el = inputs.get(uid) as any;
    const v = el?.value ?? attributeValues[uid] ?? "";
    return Array.isArray(v) ? v.join(", ") : String(v);
  }

  async function submit() {
    if (!action) return;
    running = true;
    failures = [];
    errorMessage = "";
    const targets = [...rows];
    total = targets.length;
    done = 0;
    const onProgress = (d: number) => (done = d);

    if (action === "delete") {
      const result = await runBulk(
        targets,
        (p) => client.deleteProfile(p.id),
        onProgress
      );
      if (result.succeeded.length > 0) {
        onDeleted(result.succeeded.map((p) => p.id));
      }
      finish(result.succeeded.length, result.failed, "deleted");
    } else {
      const patch: Partial<Profile> =
        action === "status"
          ? { status: newStatus }
          : {
              attributes: Object.fromEntries(
                attributeUids.map((uid) => [uid, currentValue(uid)])
              ),
            };
      const updated: Profile[] = [];
      const result = await runBulk(
        targets,
        async (p) => {
          await client.updateProfile({ id: p.id, ...structuredClone($state.snapshot(patch)) });
          updated.push({
            ...p,
            ...patch,
            attributes: { ...p.attributes, ...patch.attributes },
          });
        },
        onProgress
      );
      if (updated.length > 0) onUpdated(updated);
      finish(result.succeeded.length, result.failed, "updated");
    }
  }

  function finish(
    ok: number,
    failed: BulkFailure<Profile>[],
    verb: string
  ) {
    running = false;
    failures = failed;
    if (failed.length === 0) {
      toast.success(`${ok} profile(s) ${verb}`);
      open = false;
      clearSelection();
    } else {
      errorMessage = `${ok} profile(s) ${verb}, ${failed.length} failed.`;
      toast.error(errorMessage);
    }
  }

  const titles: Record<Action, string> = {
    delete: "Delete profiles",
    status: "Change status",
    attributes: "Set attributes",
  };
</script>

<Button variant="outline" size="sm" onclick={() => start("status")}>
  <ShieldCheck class="size-4 mr-1" /> Status
</Button>
<Button variant="outline" size="sm" onclick={() => start("attributes")}>
  <ListPlus class="size-4 mr-1" /> Attributes
</Button>
<Button variant="destructive" size="sm" onclick={() => start("delete")}>
  <Trash2 class="size-4 mr-1" /> Delete
</Button>

<Dialog.Root
  bind:open
  onOpenChange={(o) => {
    // Prevent closing while running
    if (!o && running) open = true;
  }}
>
  <Dialog.Content class="sm:max-w-2xl max-h-screen overflow-y-auto">
    <Dialog.Header>
      <Dialog.Title>{action ? titles[action] : ""}</Dialog.Title>
      <Dialog.Description>
        {#if action === "delete"}
          This action cannot be undone. This will permanently delete
          <b>{rows.length}</b> profile(s).
        {:else if action === "status"}
          The status of <b>{rows.length}</b> profile(s) will be changed.
        {:else}
          The following attributes will be added or overwritten on
          <b>{rows.length}</b> profile(s).
        {/if}
      </Dialog.Description>
    </Dialog.Header>

    {#if action === "status"}
      <div class="grid grid-cols-4 items-center gap-4 py-2">
        <Label class="text-right col-span-1" for="bulk-status">Status</Label>
        <div class="col-span-3">
          <Select
            id="bulk-status"
            name="status"
            items={Status}
            bind:value={newStatus}
            disabled={running}
          />
        </div>
      </div>
    {:else if action === "attributes"}
      <div class="grid gap-3 py-2">
        {#each attributeUids as uid (uid)}
          <div class="grid grid-cols-5 items-center gap-2">
            <Label class="col-span-2 text-right" for={uid}
              >{label(uid)} ({uid})</Label
            >
            <div class="col-span-2 grid">
              <ProfileInput
                value={attributeValues[uid] ?? ""}
                name={uid}
                {attributes}
                {client}
                editable={true}
                onchange={(e) => {
                  inputs.set(uid, e.target as HTMLElement);
                  // @ts-ignore
                  attributeValues[uid] = e.target.value;
                }}
              />
            </div>
            <Button
              variant="ghost"
              size="icon"
              class="size-8 p-0"
              disabled={running}
              onclick={() => removeAttribute(uid)}><X /></Button
            >
          </div>
        {/each}
        <div class="flex gap-2 justify-end">
          <Autocomplete items={attributeItems} bind:value={selectedAttribute} />
          <Button
            variant="ghost"
            size="icon"
            class="size-8 p-0"
            disabled={!selectedAttribute || running}
            onclick={addAttribute}><Plus class="text-success" /></Button
          >
        </div>
      </div>
    {/if}

    {#if running}
      <div class="text-sm text-muted-foreground">
        Processing {done} / {total}...
      </div>
      <progress class="w-full" value={done} max={total}></progress>
    {/if}

    <ErrorAlert message={errorMessage} />
    {#if failures.length > 0}
      <ul class="max-h-40 overflow-y-auto text-sm text-destructive list-disc pl-5">
        {#each failures as f}
          <li>{f.item.name ?? f.item.id}: {f.error}</li>
        {/each}
      </ul>
    {/if}

    <Dialog.Footer>
      <Button variant="outline" disabled={running} onclick={() => (open = false)}
        >{failures.length > 0 ? "Close" : "Cancel"}</Button
      >
      <Button
        variant={action === "delete" ? "destructive" : "default"}
        disabled={!canSubmit}
        onclick={submit}
      >
        {action === "delete" ? "Delete" : "Apply"} ({rows.length})
      </Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
