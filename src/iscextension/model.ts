export interface TenantInfo {
    id: string;
    name: string;
    tenantName: string;
    readOnly: boolean;
    type: "TENANT"
}

export interface FolderTreeNode {
    id: string
    name: string
    type: "FOLDER"
    children?: Array<FolderTreeNode | TenantInfo>
}

export function isTenantInfo(item: FolderTreeNode | TenantInfo): item is TenantInfo {
    return item !== null && item !== undefined && item.type === "TENANT";
}

export function isFolderTreeNode(item: FolderTreeNode | TenantInfo): item is FolderTreeNode {
    return item !== null && item !== undefined && item.type === "FOLDER";
}
