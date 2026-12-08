import type { ColumnDef } from "@tanstack/table-core";
import type { User } from "src/model/User";
import type { Role } from "src/model/Role";
import { renderComponent } from "$lib/components/ui/data-table";
import Actions from "./actions.svelte";
import SortableHeader from "../user-datatable/sortable-header.svelte";


export type MyColumnDef<TData> = ColumnDef<TData> & {
    isVisibleByDefault?: boolean;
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
        // The API does not return the type: it is deduced from the uid suffix
        accessorFn: (row) => {
            const r = row as unknown as Role;
            if (r.type) return r.type;
            if (r.uid?.endsWith("_neaccess_role")) return "NeaccessRole";
            if (r.uid?.endsWith("_neprofile_role")) return "NeprofileRole";
            return undefined;
        },
        header: "Type",
        cell: ({ getValue }) => {
            const v = getValue();
            return v === "NeaccessRole" ? "Portal" : v === "NeprofileRole" ? "Lifecycle" : (v ?? "");
        },
        // Filtering is done by the backend (see role-datatable.svelte)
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