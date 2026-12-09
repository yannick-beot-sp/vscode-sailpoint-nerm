<script lang="ts">
  import { X } from "lucide-svelte";
  import { Badge } from "$lib/components/ui/badge";
  import { cn } from "$lib/utils.js";

  interface Props {
    /** List of tags */
    value?: string[];
    placeholder?: string;
    id?: string;
    class?: string;
  }

  let {
    value = $bindable([]),
    placeholder = "Type a value and press Enter",
    id,
    class: className,
  }: Props = $props();

  let input = $state("");

  function addTag() {
    const tag = input.trim();
    if (tag && !value.includes(tag)) {
      value = [...value, tag];
    }
    input = "";
  }

  function removeTag(index: number) {
    value = value.filter((_, i) => i !== index);
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === "Enter") {
      // Don't submit any surrounding form
      e.preventDefault();
      addTag();
    } else if (e.key === "Backspace" && input === "" && value.length > 0) {
      removeTag(value.length - 1);
    }
  }
</script>

<div
  class={cn(
    "bg-input-background flex min-h-10 w-full flex-wrap items-center gap-1 rounded-md border px-2 py-1 focus-within:ring-1 focus-within:ring-ring",
    className
  )}
>
  {#each value as tag, i (tag)}
    <Badge variant="secondary" class="gap-1">
      {tag}
      <button
        type="button"
        class="rounded-full"
        aria-label={`Remove ${tag}`}
        onclick={() => removeTag(i)}
      >
        <X class="size-3" />
      </button>
    </Badge>
  {/each}
  <input
    {id}
    class="placeholder:text-muted-foreground min-w-32 flex-1 bg-transparent py-1 text-base outline-none md:text-sm"
    bind:value={input}
    {placeholder}
    {onkeydown}
  />
</div>
