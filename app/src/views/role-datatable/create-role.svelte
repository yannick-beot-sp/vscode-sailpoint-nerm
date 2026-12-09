<script lang="ts">
  import { Plus } from "lucide-svelte";
  import { toast } from "svelte-sonner";
  import type { Role, RoleType } from "src/model/Role";
  import type { Client } from "src/services/Client";
  import * as Sheet from "$lib/components/ui/sheet/index.js";
  import { Button, buttonVariants } from "$lib/components/ui/button/index.js";
  import { Input } from "$lib/components/ui/input/index.js";
  import { Label } from "$lib/components/ui/label/index.js";
  import { Toaster } from "$lib/components/ui/sonner/index.js";
  import Select from "$lib/components/simple-select/select.svelte";
  import ErrorAlert from "$lib/components/error-alert/error-alert.svelte";
  import TagsInput from "$lib/components/tags-input/tags-input.svelte";

  interface Props {
    client: Client;
    onCreated?: (role: Role) => void | Promise<void>;
  }

  let { client, onCreated }: Props = $props();

  const typeItems = [
    { label: "Portal", value: "NeaccessRole" },
    { label: "Lifecycle", value: "NeprofileRole" },
  ];

  let open = $state(false);
  let name = $state("");
  let uid = $state("");
  let type = $state<RoleType>("NeaccessRole");
  let groups = $state<string[]>([]);
  let saving = $state(false);
  let errorMessage = $state("");

  const canSave = $derived(
    name.trim().length > 0 &&
      uid.trim().length > 0 &&
      groups.length > 0 &&
      !saving,
  );

  function computeUid(value: string): string {
    return value.trim().toLowerCase().replace(/\s+/g, "_");
  }

  // The uid is recalculated only when the name is modified:
  // a manual change of the uid is kept until the name changes again.
  function onNameInput() {
    uid = computeUid(name);
  }

  function reset() {
    name = "";
    uid = "";
    type = "NeaccessRole";
    groups = [];
    errorMessage = "";
  }

  async function save() {
    if (!canSave) return;
    saving = true;
    errorMessage = "";
    try {
      const role = await client.createRole({
        name: name.trim(),
        uid: uid.trim(),
        type,
        groups: $state.snapshot(groups),
      });
      toast.success(`Role "${role?.name ?? name}" created`);
      open = false;
      reset();
      await onCreated?.(role);
    } catch (e: any) {
      errorMessage = `Unable to create the role: ${e?.message ?? e}`;
      toast.error(errorMessage);
    } finally {
      saving = false;
    }
  }
</script>

<Toaster />
<Sheet.Root
  bind:open
  onOpenChange={(o) => {
    if (!o) errorMessage = "";
  }}
>
  <Sheet.Trigger
    class={buttonVariants({ size: "sm", class: "mr-2 h-8" })}
  >
    <Plus class="mr-1 size-4" /> New role
  </Sheet.Trigger>
  <Sheet.Content
    side="right"
    class="sm:max-w-lg overflow-y-scroll max-h-screen"
  >
    <form
      class="flex flex-col gap-4"
      onsubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <h2 class="text-base/7 font-semibold">New role</h2>

      <div class="flex flex-col gap-2">
        <Label for="role-name">Name *</Label>
        <Input
          id="role-name"
          bind:value={name}
          oninput={onNameInput}
          required
        />
      </div>

      <div class="flex flex-col gap-2">
        <Label for="role-uid">Uid *</Label>
        <Input id="role-uid" bind:value={uid} required />
      </div>

      <div class="flex flex-col gap-2">
        <Label for="role-type">Type</Label>
        <Select id="role-type" items={typeItems} bind:value={type} />
      </div>

      <div class="flex flex-col gap-2">
        <Label for="role-groups">Groups * (at least one)</Label>
        <TagsInput id="role-groups" bind:value={groups} />
      </div>

      <ErrorAlert message={errorMessage} />

      <Button type="submit" disabled={!canSave}>Create</Button>
    </form>
  </Sheet.Content>
</Sheet.Root>
