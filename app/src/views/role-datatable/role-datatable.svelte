<script lang="ts">
  import DataTable from "../user-datatable/data-table.svelte";
  import { columns } from "./columns.js";
  import { onMount } from "svelte";
  import type { Role, RoleType } from "src/model/Role";
  import type { ColumnFiltersState } from "@tanstack/table-core";
  import { ClientFactory } from "../../services/ClientFactory";
  import Spinner from "$lib/components/Spinner.svelte";
  import CreateRole from "./create-role.svelte";
  import { filters } from "./faceted-filters";

  const tableId = "role";
  let client = ClientFactory.getClient();
  let roles: Role[] = $state<Role[]>([]);
  let loading = $state(true);
  let roleType: RoleType | undefined = undefined;

  // The filter on the type is done by the backend: only one selected type is sent to the API.
  // None or both selected => no filter
  function getRoleType(
    columnFilters?: ColumnFiltersState
  ): RoleType | undefined {
    const values = columnFilters?.find((f) => f.id === "type")?.value as
      | string[]
      | undefined;
    return values?.length === 1 ? (values[0] as RoleType) : undefined;
  }

  async function getData(forceRefresh?: boolean) {
    loading = true;
    roles = await client.getRoles(forceRefresh, roleType);
    loading = false;
  }

  async function onColumnFiltersChange(columnFilters: ColumnFiltersState) {
    const newType = getRoleType(columnFilters);
    if (newType === roleType) {
      return;
    }
    roleType = newType;
    // Don't show the spinner (and so don't destroy the table) when filtering
    roles = await client.getRoles(false, roleType);
  }

  onMount(async () => {
    roleType = getRoleType(await client.getColumnFiltersState(tableId));
    await getData();
  });
</script>

{#if loading}
  <div class="flex justify-center gap-3">
    <Spinner show={true} />
  </div>
{:else}
  <DataTable
    bind:data={roles}
    {columns}
    {client}
    refresh={getData}
    {tableId}
    {filters}
    {onColumnFiltersChange}
  >
    {#snippet toolbar()}
      <CreateRole {client} onCreated={() => getData(true)} />
    {/snippet}
  </DataTable>
{/if}
