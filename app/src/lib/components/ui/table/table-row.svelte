<script lang="ts">
	import type { HTMLAttributes } from "svelte/elements";
	import type { WithElementRef } from "bits-ui";
	import { cn } from "$lib/utils.js";

	let {
		ref = $bindable(null),
		class: className,
		children,
		...restProps
	}: WithElementRef<HTMLAttributes<HTMLTableRowElement>> = $props();
</script>

<tr
	bind:this={ref}
	class={cn(
		"hover:bg-muted/50 data-[state=selected]:bg-[var(--vscode-list-inactiveSelectionBackground,hsl(var(--muted)))] data-[state=selected]:text-[var(--vscode-list-inactiveSelectionForeground,inherit)] focus-within:data-[state=selected]:bg-[var(--vscode-list-activeSelectionBackground,hsl(var(--muted)))] focus-within:data-[state=selected]:text-[var(--vscode-list-activeSelectionForeground,inherit)] border-b transition-colors",
		className
	)}
	{...restProps}
>
	{@render children?.()}
</tr>
