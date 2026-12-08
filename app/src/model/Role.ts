/** NeaccessRole = Portal, NeprofileRole = Lifecycle */
export type RoleType = "NeprofileRole" | "NeaccessRole";

export type Role = {
    id: string;
    uid: string;
    name: string;
    groups: string[];
    type?: RoleType; // for creation
}