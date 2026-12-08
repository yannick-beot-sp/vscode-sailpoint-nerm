import type { FacetedFilter } from "src/model/FacetedFilter";

import { Globe, RefreshCw } from 'lucide-svelte';

export const filters: FacetedFilter[] = [
    {
        columnName: "type",
        title: "Type",
        options: [{
            label: "Portal",
            value: "NeaccessRole",
            icon: Globe
        },
        {
            label: "Lifecycle",
            value: "NeprofileRole",
            icon: RefreshCw
        }]
    }
]
