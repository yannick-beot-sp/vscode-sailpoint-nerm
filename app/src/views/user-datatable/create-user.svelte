<script lang="ts">
  import { Plus } from "lucide-svelte";
  import { toast } from "svelte-sonner";
  import type { User, UserTypeValue } from "src/model/User";
  import type { Client } from "src/services/Client";
  import * as Sheet from "$lib/components/ui/sheet/index.js";
  import { Button, buttonVariants } from "$lib/components/ui/button/index.js";
  import { Input } from "$lib/components/ui/input/index.js";
  import { Label } from "$lib/components/ui/label/index.js";
  import { Toaster } from "$lib/components/ui/sonner/index.js";
  import Select from "$lib/components/simple-select/select.svelte";
  import TagsInput from "$lib/components/tags-input/tags-input.svelte";
  import ErrorAlert from "$lib/components/error-alert/error-alert.svelte";

  interface Props {
    client: Client;
    onCreated?: (user: User) => void | Promise<void>;
  }

  let { client, onCreated }: Props = $props();

  const typeItems = [
    { label: "Lifecycle User", value: "NeprofileUser" },
    { label: "Portal User", value: "NeaccessUser" },
  ];
  const statusItems = [
    { label: "Active", value: "Active" },
    { label: "Pending", value: "Pending" },
    { label: "Disabled", value: "Disabled" },
  ];

  const localeItems = [
    { label: "", value: "" },
    ...[
    "en",
    "fr",
    "es",
    "de",
    "fr-CA",
    "zh-TW",
    "pt-BR",
    "ko",
    "ja-JP",
    "it",
    "da",
    "nl",
    ].map((x) => ({ label: x, value: x })),
  ];

  let open = $state(false);
  let name = $state("");
  let email = $state("");
  let login = $state("");
  let title = $state("");
  let type = $state<UserTypeValue>("NeprofileUser");
  let status = $state("Active");
  let groupStrings = $state<string[]>([]);
  let locale = $state("");
  let password = $state("");
  let saving = $state(false);
  let errorMessage = $state("");

  const canSave = $derived(
    name.trim().length > 0 &&
      email.trim().length > 0 &&
      login.trim().length > 0 &&
      !saving,
  );

  function reset() {
    name = "";
    email = "";
    login = "";
    title = "";
    type = "NeprofileUser";
    status = "Active";
    groupStrings = [];
    locale = "";
    password = "";
    errorMessage = "";
  }

  function opt(value: string): string | undefined {
    const v = value.trim();
    return v.length > 0 ? v : undefined;
  }

  async function save() {
    if (!canSave) return;
    saving = true;
    errorMessage = "";
    try {
      const user = await client.createUser({
        name: name.trim(),
        email: email.trim(),
        login: login.trim(),
        type,
        status: status as any,
        title: opt(title),
        group_strings: opt(groupStrings.join(",")),
        locale: opt(locale),
        password: type === "NeaccessUser" ? opt(password) : undefined,
      });
      toast.success(`User "${user?.name ?? name}" created`);
      open = false;
      reset();
      await onCreated?.(user);
    } catch (e: any) {
      errorMessage = `Unable to create the user: ${e?.message ?? e}`;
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
    <Plus class="mr-1 size-4" /> New user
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
      <h2 class="text-base/7 font-semibold">New user</h2>

      <div class="flex flex-col gap-2">
        <Label for="user-name">Name *</Label>
        <Input id="user-name" bind:value={name} required />
      </div>

      <div class="flex flex-col gap-2">
        <Label for="user-email">Email *</Label>
        <Input id="user-email" type="email" bind:value={email} required />
      </div>

      <div class="flex flex-col gap-2">
        <Label for="user-login">Login *</Label>
        <Input id="user-login" bind:value={login} required />
      </div>

      <div class="flex flex-col gap-2">
        <Label for="user-type">Type</Label>
        <Select id="user-type" items={typeItems} bind:value={type} />
      </div>

      <div class="flex flex-col gap-2">
        <Label for="user-status">Status</Label>
        <Select id="user-status" items={statusItems} bind:value={status} />
      </div>

      <div class="flex flex-col gap-2">
        <Label for="user-title">Title</Label>
        <Input id="user-title" bind:value={title} />
      </div>

      <div class="flex flex-col gap-2">
        <Label for="user-groups">Group strings</Label>
        <TagsInput id="user-groups" bind:value={groupStrings} />
      </div>

      <div class="flex flex-col gap-2">
        <Label for="user-locale">Locale</Label>
        <Select id="user-locale" items={localeItems} bind:value={locale} />
      </div>

      {#if type === "NeaccessUser"}
        <div class="flex flex-col gap-2">
          <Label for="user-password">Password</Label>
          <Input id="user-password" type="password" bind:value={password} />
        </div>
      {/if}

      <ErrorAlert message={errorMessage} />

      <Button type="submit" disabled={!canSave}>Create</Button>
    </form>
  </Sheet.Content>
</Sheet.Root>
