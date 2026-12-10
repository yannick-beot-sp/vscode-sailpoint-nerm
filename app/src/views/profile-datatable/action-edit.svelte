<script lang="ts">
  import { toast } from "svelte-sonner";
  import { Eye, Pen, CirclePlus, Search, X } from "lucide-svelte";
  import { Input } from "$lib/components/ui/input/index.js";

  import { Button, buttonVariants } from "$lib/components/ui/button/index.js";
  import * as Sheet from "$lib/components/ui/sheet/index.js";
  import Autocomplete from "$lib/components/combobox/combobox.svelte";
  import { Label } from "$lib/components/ui/label";
  import ErrorAlert from "$lib/components/error-alert/error-alert.svelte";

  import type { Client } from "src/services/Client";
  import type { Profile } from "src/model/Profile";
  import type { Attribute } from "src/model/Attribute";

  import ProfileInput from "./profile-input.svelte";
  import ViewSystemAttributes from "./view-system-attributes.svelte";
  import EditSystemAttributes from "./edit-system-attributes.svelte";
  import type { Item } from "$lib/components/Item";
  import { compare } from "$lib/utils/stringUtils";

  interface listItem<T> {
    original: T;
    status?: "Deleted" | "Added";
    new?: boolean;
  }

  interface Props {
    profile: Profile;
    client: Client;
    attributes: Attribute[];
    updateRow: (p: Profile) => void;
    mode: "view" | "edit";
    open?: boolean;
    hidden?: boolean;
  }
  let updated = $state(false);
  let {
    profile,
    client,
    attributes,
    updateRow,
    mode,
    open = false,
    hidden = false,
  }: Props = $props();

  let edit = $state(mode === "edit");
  function getAttributeDisplayName(key: string) {
    return attributes.find((x) => x.uid === key)?.label;
  }

  let updates = new Set<HTMLElement>();

  function onchange(event: Event) {
    updates.add(event.target as HTMLElement);
    updated = true;
  }

  async function save() {
    console.log("> save");
    const updatedProfile: Profile = {
      id: profile.id,
      attributes: {},
    };
    for (const item of updates) {
      console.log({ item });

      const accessor = item.dataset?.accessor;
      // @ts-ignore
      const value = item.value;
      console.log({ accessor, value });

      if (!accessor) {
        console.warn("Could not find accessor on ", item);
        continue;
      }
      const index = accessor.indexOf(".");
      if (index > 0) {
        const key = accessor.substring(index + 1);
        updatedProfile.attributes[key] = value;
      } else {
        // @ts-ignore
        updatedProfile[accessor] = value;
      }
    }
    errorMessage = "";
    try {
      await client.updateProfile(updatedProfile);
    } catch (e: any) {
      errorMessage = `Unable to update the profile: ${e?.message ?? e}`;
      toast.error(errorMessage);
      return;
    }
    updated = false;
    addedKeys = [];
    const mergedAttributes = {
      ...profile.attributes,
      ...updatedProfile.attributes,
    };
    updateRow({ ...profile, ...updatedProfile, attributes: mergedAttributes });
    toast.success("Profile updated");
  }

  let errorMessage = $state("");

  let isOpen = $state(open);
  let selectedAttribute = $state<string>();
  // Attributes added during this edition, in order of addition
  let addedKeys = $state<string[]>([]);

  // Existing attributes sorted alphabetically, then the newly added ones
  // in order of addition, just above the attribute selector
  let displayedKeys = $derived.by(() => {
    const keys = Object.keys(profile.attributes ?? {});
    const sorted = keys
      .filter((k) => !addedKeys.includes(k))
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
    return [...sorted, ...addedKeys.filter((k) => keys.includes(k))];
  });

  let searchText = $state("");

  function valueToString(v: unknown): string {
    if (v === null || v === undefined) return "";
    if (typeof v === "object") {
      try {
        return JSON.stringify(v);
      } catch {
        return String(v);
      }
    }
    return String(v);
  }

  // Filter on technical name, label or value (newly added attributes stay visible)
  let filteredKeys = $derived.by(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return displayedKeys;
    return displayedKeys.filter((k) => {
      if (addedKeys.includes(k)) return true;
      return (
        k.toLowerCase().includes(q) ||
        (getAttributeDisplayName(k) ?? "").toLowerCase().includes(q) ||
        valueToString(profile.attributes?.[k]).toLowerCase().includes(q)
      );
    });
  });

  let attributesMap = $derived.by(() => {
    let attributesMap = new Map<string, boolean>();
    if (profile.attributes) {
      Object.keys(profile.attributes).forEach((x) => {
        attributesMap.set(x, true);
      });
    }
    return attributesMap;
  });

  let newAttributeItems: Item[] = $derived(
    attributes
      .filter((x) => !attributesMap.has(x.uid))
      .map((x) => ({ label: `${x.label} (${x.uid})`, value: x.uid }))
      .sort((a, b) => compare(a.label, b.label))
  );

  function handleAdd() {
    console.log(">handleAdd");
    if (selectedAttribute) {
      // const newAttr = attributes.find((x) => x.uid === selectedAttribute);
      if (profile.attributes) {
        profile.attributes[selectedAttribute] = "";
      } else {
        profile.attributes = {
          [selectedAttribute]: ""
        };
      }

      addedKeys = [...addedKeys, selectedAttribute];
      selectedAttribute = undefined;
      updated = true;
    }
  }
</script>


<Sheet.Root
  bind:open={isOpen}
  onOpenChange={(o) => {
    if (!o) {
      errorMessage = "";
      addedKeys = [];
      searchText = "";
    }
  }}
>
  {#if !hidden}
    <Sheet.Trigger
      class={buttonVariants({
        variant: "ghost",
        size: "icon",
        class: "relative size-8 p-0",
      })}
    >
      {#if mode === "edit"}
        <Pen />
      {:else}
        <Eye />
      {/if}
    </Sheet.Trigger>
  {/if}
  <Sheet.Content
    side="right"
    class="sm:max-w-3xl overflow-y-scroll max-h-screen"
  >
    <Sheet.Title
      >{profile.name}
      {#if edit}
        <Button
          variant="ghost"
          size="icon"
          class="relative size-8 p-0"
          onclick={async () => {
            edit = false;
          }}
        >
          <Eye />
        </Button>
      {:else}
        <Button
          variant="ghost"
          size="icon"
          class="relative size-8 p-0"
          onclick={async () => {
            edit = true;
          }}
        >
          <Pen />
        </Button>
      {/if}
    </Sheet.Title>
    <div class="grid gap-4 py-4">
      {#if edit}
        <EditSystemAttributes {profile} {onchange}></EditSystemAttributes>
      {:else}
        <ViewSystemAttributes {profile}></ViewSystemAttributes>
      {/if}
      {#if profile.attributes}
        <div class="relative">
          <Search
            class="absolute left-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="text"
            placeholder="Search attribute or value"
            class="pl-8 pr-8"
            bind:value={searchText}
          />
          {#if searchText}
            <button
              type="button"
              aria-label="Clear search"
              class="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              onclick={() => (searchText = "")}
            >
              <X class="size-4" />
            </button>
          {/if}
        </div>
        {#each filteredKeys as key (key)}
          <div class="grid grid-cols-4 items-center gap-4">
            <Label for={key} class="text-right col-span-2"
              >{getAttributeDisplayName(key)} ({key})</Label
            >
            <ProfileInput
              value={profile.attributes[key]}
              name={key}
              {attributes}
              {onchange}
              {client}
              editable={edit}
            ></ProfileInput>
          </div>
        {/each}
      {/if}
      {#if edit}
        <div
          class="flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2"
        >
          <Autocomplete
            items={newAttributeItems}
            bind:value={selectedAttribute}
          />
          <Button
            variant="ghost"
            size="icon"
            class="relative size-8 p-0"
            onclick={async () => handleAdd()}
            disabled={!selectedAttribute}
          >
            <CirclePlus class="text-success" />
          </Button>
        </div>
      {/if}
    </div>
    <ErrorAlert message={errorMessage} />
    {#if edit}
      <Sheet.Footer>
        <Button type="submit" disabled={!updated} onclick={async () => save()}
          >Save changes</Button
        >
      </Sheet.Footer>
    {/if}
  </Sheet.Content>
</Sheet.Root>
