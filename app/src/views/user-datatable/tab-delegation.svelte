<script lang="ts">
  import { UserType, type User } from "src/model/User";
  import type { Client } from "src/services/Client";
  import { Separator } from "$lib/components/ui/separator/index.js";
  import DelegationSection from "./delegation-section.svelte";

  interface Props {
    user: User;
    client: Client;
  }

  let { user, client }: Props = $props();
</script>

{#if user.type === UserType.NeprofileUser}
  <DelegationSection {user} {client} direction="to" title="Delegated to" />
  <Separator class="my-6" />
  <DelegationSection {user} {client} direction="from" title="Delegated from" />
{:else}
  <p class="text-sm text-muted-foreground">
    Delegations are only available for lifecycle users.
  </p>
{/if}
