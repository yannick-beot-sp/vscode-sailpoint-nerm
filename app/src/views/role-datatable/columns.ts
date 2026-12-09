import type { ColumnDef } from "@tanstack/table-core";
import type { User } from "src/model/User";
import { renderComponent } from "$lib/components/ui/data-table";
import Actions from "./actions.svelte";
import SortableHeader from "../user-datatable/sortable-header.svelte";


export type MyColumnDef<TData> = ColumnDef<TData> & {
    isVisibleByDefault?: boolean;
    /** The column is never displayed: it only exists to support a filter */
    filterOnly?: boolean;
};

export const columns: MyColumnDef<User>[] = [
    {
        accessorKey: "name",
        header: ({ column }) =>
            renderComponent(SortableHeader, {
                onclick: () => column.toggleSorting(column.getIsSorted() === "asc"),
                label: "Name"
            }),
        enableHiding: false
    },
    {
        id: "type",
        // The API does not return the type of a role (and the uid is user-defined, so it can't be used to deduce it).
        // This column is never displayed: it only supports the "Type" faceted filter, which is done by the backend
        // (see role-datatable.svelte)
        accessorFn: () => undefined,
        header: "Type",
        filterOnly: true,
        enableHiding: false,
        filterFn: () => true
    },
    {
        id: "id",
        accessorKey: "id",
        header: "ID",
        isVisibleByDefault: false
    },
    {
        id: "actions",
        cell: ({ row, table }) => {
            return renderComponent(Actions, { row, table });
        },
        enableHiding: false
    },
];