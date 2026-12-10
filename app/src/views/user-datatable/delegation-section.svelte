<script lang="ts">
  import { toast } from "svelte-sonner";
  import { UserType, type User } from "src/model/User";
  import type { Delegation } from "src/model/Delegation";
  import { CirclePlus, RotateCw, Sparkles, Trash2 } from "lucide-svelte";
  import { Button } from "$lib/components/ui/button";
  import Autocomplete from "$lib/components/combobox/combobox.svelte";
  import { Label } from "$lib/components/ui/label/index.js";
  import Spinner from "$lib/components/Spinner.svelte";
  import type { Item } from "$lib/components/Item";
  import type { Client } from "src/services/Client";
  import { onMount } from "svelte";
  import ErrorAlert from "$lib/components/error-alert/error-alert.svelte";
  import { compare } from "$lib/utils/stringUtils";

  interface listItem {
    original: Delegation & { name: string };
    status?: "Deleted" | "Added";
    new?: boolean;
  }

  interface Props {
    user: User;
    client: Client;
    /**
     * "to": the user delegates to others (user is the delegator)
     * "from": others delegate to the user (user is the delegate)
     */
    direction: "to" | "from";
    title: string;
  }

  let { user, client, direction, title }: Props = $props();

  function computeDisplayname(u: User | undefined, defaultValue = "N/A") {
    if (!u) return defaultValue;
    const name = [u.name, u.email ? `(${u.email})` : undefined]
      .join(" ")
      .trim();
    return name || defaultValue;
  }

  /** id of the user on the "other side" of the delegation */
  function otherId(d: Delegation): string {
    return direction === "to" ? d.delegate_id : d.delegator_id;
  }

  let errorMessage = $state("");
  let loading = $state(true);
  let updated = $state(false);

  let users = $state<User[]>([]);
  let items: listItem[] = $state([]);
  let selectedUser = $state<string>();

  let userMap = $derived.by(() => {
    const m = new Map<string, User>();
    users.forEach((x) => m.set(x.id, x));
    return m;
  });

  let usedIds = $derived(new Set(items.map((x) => otherId(x.original))));

  let userItems: Item[] = $derived(
    users
      // delegation is only supported between lifecycle users
      .filter(
        (x) =>
          x.type === UserType.NeprofileUser &&
          x.id !== user.id &&
          !usedIds.has(x.id)
      )
      .map((x) => ({ label: x.name, value: x.id }))
      .sort((a, b) => compare(a.label, b.label))
  );

  function getItem(id: string) {
    return items.find((x) => id === x.original.id);
  }

  function handleDelete(id: string) {
    const item = getItem(id);
    if (item) {
      item.status = "Deleted";
      updated = true;
    }
  }

  function handleRestore(id: string) {
    const item = getItem(id);
    if (item) {
      item.status = "Added";
      updated = true;
    }
  }

  function handleAdd() {
    if (!selectedUser) return;
    const other = userMap.get(selectedUser);
    items.push({
      original: {
        id: crypto.randomUUID(),
        delegator_id: direction === "to" ? user.id : selectedUser,
        delegate_id: direction === "to" ? selectedUser : user.id,
        name: computeDisplayname(other),
      },
      new: true,
      status: "Added",
    });
    selectedUser = undefined;
    updated = true;
  }

  async function getData(forceRefresh?: boolean) {
    loading = true;
    try {
      users = await client.getUsers(forceRefresh);
      const delegations = await client.getDelegations(
        direction === "to"
          ? { delegator_id: user.id }
          : { delegate_id: user.id }
      );
      items = delegations
        .map((x) => ({
          original: {
            ...x,
            name: computeDisplayname(userMap.get(otherId(x))),
          },
        }))
        .sort((a, b) => compare(a.original.name, b.original.name));
      updated = false;
    } catch (e: any) {
      errorMessage = `Unable to load the delegations: ${e?.message ?? e}`;
    } finally {
      loading = false;
    }
  }

  async function save() {
    errorMessage = "";
    try {
      await doSave();
    } catch (e: any) {
      errorMessage = `Unable to update the delegations: ${e?.message ?? e}`;
      toast.error(errorMessage);
    }
  }

  async function doSave() {
    const toRemove = items.filter((x) => x.status === "Deleted" && !x.new);
    for (const element of toRemove) {
      await client.removeDelegation(element.original.id);
      // already removed: do not try again if a later step fails
      items = items.filter((x) => x !== element);
    }

    // new items that were added then deleted before saving are just dropped
    items = items.filter((x) => !(x.new && x.status === "Deleted"));

    const toAdd = items.filter((x) => x.status === "Added" && x.new);
    for (const element of toAdd) {
      const created = await client.addDelegation({
        delegator_id: element.original.delegator_id,
        delegate_id: element.original.delegate_id,
      });
      element.original.id = created.id;
      element.new = false;
    }

    items = items.filter((x) => x.status !== "Deleted");
    toast.success("Delegations updated");
    updated = false;
  }

  onMount(async () => {
    await getData();
  });
</script>

<div class="flex flex-col mb-4">
  <Label class="label">{title}</Label>

  <div class="flex gap-2 mb-4 mt-2 items-center">
    <Autocomplete
      items={userItems}
      bind:value={selectedUser}
      disabled={loading}
    />
    <Button
      onclick={async () => getData(true)}
      size="icon"
      class="relative size-8 p-0"><RotateCw /></Button
    >
    <Button
      variant="ghost"
      size="icon"
      class="relative size-8 p-0"
      onclick={() => handleAdd()}
      disabled={!selectedUser}
    >
      <CirclePlus class="text-success" />
    </Button>
  </div>
</div>
<div class="flex justify-center gap-3">
  <Spinner show={loading} />
</div>
{#if !loading}
  {#if items.length > 0}
    <ul role="list" class="divide-y divide-gray-100">
      {#each items as item}
        <li class="flex justify-between gap-x-6 py-2">
          <div
            class={[
              "flex",
              "min-w-0",
              "gap-x-4",
              item.status === "Deleted" && "deleted",
            ]}
          >
            <div class="min-w-0 flex-auto">
              <p class="text-sm/6">{item.original.name}</p>
            </div>
            <span>
              {#if item.new}
                <Sparkles class="ml-1" />
              {/if}
            </span>
            <div class="hidden shrink-0 sm:flex sm:flex-col sm:items-end">
              {#if item.status !== "Deleted"}
                <Button
                  variant="ghost"
                  size="icon"
                  class="relative size-8 p-0"
                  onclick={() => handleDelete(item.original.id)}
                >
                  <Trash2 class="text-destructive" />
                </Button>
              {:else}
                <Button
                  variant="ghost"
                  size="icon"
                  class="relative size-8 p-0"
                  onclick={() => handleRestore(item.original.id)}
                >
                  <CirclePlus class="text-success" />
                </Button>
              {/if}
            </div>
          </div>
        </li>
      {/each}
    </ul>
  {:else}
    <div class="flex justify-center gap-3">No delegation</div>
  {/if}
{/if}
<div class="mt-5"><ErrorAlert message={errorMessage} /></div>
<Button onclick={save} class="mt-5" disabled={!updated}>Save</Button>

<style>
  .deleted {
    text-decoration: line-through;
    color: rgba(156, 163, 175, var(--tw-text-opacity));
  }
</style>
