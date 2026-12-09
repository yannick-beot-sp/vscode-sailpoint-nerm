<script lang="ts">
  interface Props {
    message?: string;
  }

  let { message = "" }: Props = $props();
</script>

{#if message}
  <div
    class="rounded-md px-3 py-2 text-sm"
    style="background-color: var(--vscode-activityErrorBadge-background); color: var(--vscode-activityErrorBadge-foreground);"
    role="alert"
  >
    {message}
  </div>
{/if}
