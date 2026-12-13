<script lang="ts" generics="TData, TValue">
  import {
    type ColumnFiltersState,
    type PaginationState,
    type SortingState,
    type VisibilityState,
    type RowSelectionState,
    getCoreRowModel,
    getFacetedRowModel,
    getFacetedUniqueValues,
    getFilteredRowModel,
    getPaginationRowModel,
    getSortedRowModel,
  } from "@tanstack/table-core";
  import {
    createSvelteTable,
    FlexRender,
  } from "$lib/components/ui/data-table/index.js";
  import * as Table from "$lib/components/ui/table/index.js";
  import DataTablePagination from "$lib/components/ui/data-table/data-table-pagination.svelte";
  import ChooseColumns from "./choose-columns.svelte";
  import { createVisibilityMap } from "$lib/dataTableUtils";
  import type { MyColumnDef } from "./columns";
  import type { Client } from "src/services/Client";
  import { onMount, type Snippet } from "svelte";
  import { Input } from "$lib/components/ui/input";
  import { RotateCw, X } from "lucide-svelte";
  import { Button } from "$lib/components/ui/button";
  import type { FacetedFilter } from "src/model/FacetedFilter";
  import DataTableFacetedFilter from "$lib/components/data-table-faceted-filter.svelte";
  type Props = {
    columns: MyColumnDef<TData>[];
    data: TData[];
    client: Client;
    tableId: string;
    refresh: (forceRefresh?: boolean) => Promise<void>;
    meta?: any;
    filters?: FacetedFilter[];
    /** Called when the column filters change (e.g. to filter in the backend) */
    onColumnFiltersChange?: (filters: ColumnFiltersState) => void;
    /** Extra content displayed at the beginning of the toolbar (e.g. a "New" button) */
    toolbar?: Snippet;
    /** Display a checkbox column to select rows (requires a `bulkActions` snippet to be useful) */
    selectable?: boolean;
    /**
     * Actions applied to the selected rows. Only rows matching the current filters are provided.
     */
    bulkActions?: Snippet<[BulkContext<TData>]>;
  };

  type BulkContext<T> = {
    /** Selected rows, restricted to the rows that match the current filters */
    rows: T[];
    clearSelection: () => void;
  };

  let {
    data = $bindable(),
    columns,
    client,
    tableId,
    refresh,
    meta,
    filters,
    onColumnFiltersChange,
    toolbar,
    selectable = false,
    bulkActions,
  }: Props = $props();
  let pagination = $state<PaginationState>(
    client.getPaginationState() ?? { pageIndex: 0, pageSize: 10 }
  );
  let sorting = $state<SortingState>(client.getSortingState() ?? []);
  let columnVisibility = $state<VisibilityState>(createVisibilityMap(columns));
  let columnFilters = $state<ColumnFiltersState>([]);
  let globalFilter = $state(client.getGlobalFilter());
  let rowSelection = $state<RowSelectionState>({});
  const table = createSvelteTable({
    get data() {
      return data;
    },
    columns,
    getRowId: (row: any, index: number) => row?.id ?? String(index),
    enableRowSelection: selectable,
    onRowSelectionChange: (updater) => {
      if (typeof updater === "function") {
        rowSelection = updater(rowSelection);
      } else {
        rowSelection = updater;
      }
    },
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(), // needed for client-side global filtering
    globalFilterFn: "includesString", // built-in filter function
    getPaginationRowModel: getPaginationRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),

    onSortingChange: (updater) => {
      if (typeof updater === "function") {
        sorting = updater(sorting);
      } else {
        sorting = updater;
      }
      client.setSortingState(sorting);
    },
    onPaginationChange: (updater) => {
      if (typeof updater === "function") {
        pagination = updater(pagination);
      } else {
        pagination = updater;
      }
      client.setPaginationState(pagination);
    },
    onColumnFiltersChange: (updater) => {
      if (typeof updater === "function") {
        columnFilters = updater(columnFilters);
      } else {
        columnFilters = updater;
      }
      client.setColumnFiltersState(tableId, $state.snapshot(columnFilters));
      onColumnFiltersChange?.($state.snapshot(columnFilters));
    },
    onColumnVisibilityChange: (updater) => {
      if (typeof updater === "function") {
        columnVisibility = updater(columnVisibility);
      } else {
        columnVisibility = updater;
      }
      client.setTableVisibilityState(tableId, columnVisibility);
    },
    onGlobalFilterChange: (updater) => {
      console.log(">onGlobalFilterChange");

      if (typeof updater === "function") {
        globalFilter = updater(globalFilter);
      } else {
        globalFilter = updater;
      }
      client.setGlobalFilter($state.snapshot(globalFilter) as string);
    },
    state: {
      get pagination() {
        return pagination;
      },
      get sorting() {
        return sorting;
      },
      get columnVisibility() {
        return columnVisibility;
      },
      get globalFilter() {
        return globalFilter;
      },
      get columnFilters() {
        return columnFilters;
      },
      get rowSelection() {
        return rowSelection;
      },
    },
    meta: {
      ...meta,
      client,
      removeRow: async (rowIndex: number) => {
        console.log(">table.meta.removeRow");
        // Note: Svelte react on array assignment
        // So here, I clone the data, remove the row and pass the result to the variable data to "update" data
        const copyData = [...data];
        copyData.splice(rowIndex, 1);
        data = copyData;
        // XXX TODO actually remove from client
      },
      updateRow: async (rowIndex: number, updatedRow: TData) => {
        console.log(">table.meta.updateRow");
        const copyData = [...data];
        copyData[rowIndex] = updatedRow;
        data = copyData;
      },
    },
  });

  onMount(async () => {
    const visibilityState = await client.getTableVisibilityState(tableId);
    if (visibilityState) {
      columnVisibility = {
        ...visibilityState,
        // A filter-only column must stay hidden whatever the persisted state
        ...Object.fromEntries(
          columns.filter((c) => c.filterOnly && c.id).map((c) => [c.id, false])
        ),
      };
    }
    const columnFiltersState = await client.getColumnFiltersState(tableId);
    if (columnFiltersState) {
      columnFilters = columnFiltersState;
    }
  });

  // All the rows matching the filters (all pages)
  const filteredRows = $derived(
    selectable ? table.getFilteredRowModel().rows : []
  );
  const selectedRows = $derived(
    filteredRows.filter((r) => rowSelection[r.id]).map((r) => r.original)
  );
  const allSelected = $derived(
    filteredRows.length > 0 && selectedRows.length === filteredRows.length
  );
  const someSelected = $derived(selectedRows.length > 0 && !allSelected);

  function toggleAll(checked: boolean) {
    const next = { ...rowSelection };
    for (const r of filteredRows) {
      if (checked) next[r.id] = true;
      else delete next[r.id];
    }
    rowSelection = next;
  }

  function clearSelection() {
    rowSelection = {};
  }

  const isFiltered = $derived(table.getState().columnFilters.length > 0);
</script>

<div>
  <div class="flex items-center py-4">
    {@render toolbar?.()}
    <div class="relative max-w-sm w-full">
      <Input
        placeholder="Filter..."
        value={globalFilter}
        onChange={(e) => table.setGlobalFilter(String(e.target.value))}
        oninput={(e) => table.setGlobalFilter(String(e.target.value))}
        class="pr-8"
      />
      {#if globalFilter}
        <button
          type="button"
          aria-label="Clear search"
          class="absolute right-2 top-1/2 -translate-y-1/2 opacity-60 hover:opacity-100"
          onclick={() => table.setGlobalFilter("")}
        >
          <X class="h-4 w-4" />
        </button>
      {/if}
    </div>
    {#if filters}
      {#each filters as filter}
        <DataTableFacetedFilter
          column={table.getColumn(filter.columnName)!}
          title={filter.title}
          options={filter.options}
        />
      {/each}
    {/if}
    {#if isFiltered || globalFilter}
      <Button
        variant="link"
        onclick={() => {
          table.resetColumnFilters();
          table.setGlobalFilter("");
        }}
        class="h-8 px-2 lg:px-3"
      >
        Clear Filter
      </Button>
    {/if}
    <Button
      onclick={async () => {
        await refresh(true);
      }}
      size="sm"
      class="ml-auto hidden h-8 lg:flex"
      variant="outline"><RotateCw /></Button
    >
    <ChooseColumns {table} />
  </div>

  {#if selectable && selectedRows.length > 0}
    <div
      class="flex flex-wrap items-center gap-2 rounded-md border bg-[var(--vscode-list-inactiveSelectionBackground,hsl(var(--muted)))] text-[var(--vscode-list-inactiveSelectionForeground,inherit)] px-3 py-2 mb-2"
    >
      <span class="text-sm font-medium">
        {selectedRows.length} selected
        <span class="opacity-70"
          >(out of {filteredRows.length} matching the filters)</span
        >
      </span>
      {#if !allSelected}
        <Button variant="link" size="sm" onclick={() => toggleAll(true)}>
          Select all {filteredRows.length}
        </Button>
      {/if}
      <div class="ml-auto flex items-center gap-2">
        {@render bulkActions?.({ rows: selectedRows, clearSelection })}
        <Button variant="ghost" size="sm" onclick={clearSelection}>
          Clear selection
        </Button>
      </div>
    </div>
  {/if}

  <div class="rounded-md border">
    <Table.Root>
      <Table.Header>
        {#each table.getHeaderGroups() as headerGroup (headerGroup.id)}
          <Table.Row>
            {#if selectable}
              <Table.Head class="w-8">
                <input
                  type="checkbox"
                  aria-label="Select all rows matching the filters"
                  checked={allSelected}
                  indeterminate={someSelected}
                  onchange={(e) => toggleAll(e.currentTarget.checked)}
                />
              </Table.Head>
            {/if}
            {#each headerGroup.headers as header (header.id)}
              <Table.Head>
                {#if !header.isPlaceholder}
                  <FlexRender
                    content={header.column.columnDef.header}
                    context={header.getContext()}
                  />
                {/if}
              </Table.Head>
            {/each}
          </Table.Row>
        {/each}
      </Table.Header>
      <Table.Body>
        {#each table.getRowModel().rows as row (row.id)}
          <Table.Row data-state={rowSelection[row.id] && "selected"}>
            {#if selectable}
              <Table.Cell class="w-8">
                <input
                  type="checkbox"
                  aria-label="Select row"
                  checked={!!rowSelection[row.id]}
                  onchange={(e) => {
                    const next = { ...rowSelection };
                    if (e.currentTarget.checked) next[row.id] = true;
                    else delete next[row.id];
                    rowSelection = next;
                  }}
                />
              </Table.Cell>
            {/if}
            {#each row.getVisibleCells() as cell (cell.id)}
              <Table.Cell>
                <FlexRender
                  content={cell.column.columnDef.cell}
                  context={cell.getContext()}
                />
              </Table.Cell>
            {/each}
          </Table.Row>
        {:else}
          <Table.Row>
            <Table.Cell colspan={columns.length + (selectable ? 1 : 0)} class="h-24 text-center">
              No results.
            </Table.Cell>
          </Table.Row>
        {/each}
      </Table.Body>
    </Table.Root>
    <DataTablePagination {table} />
  </div>
</div>
