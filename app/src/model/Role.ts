/** NeaccessRole = Portal, NeprofileRole = Lifecycle */
export type RoleType = "NeprofileRole" | "NeaccessRole";

export type NewRole = {
    name: string;
    uid: string;
    type: RoleType;
    groups?: string[];
}

export type Role = {
    id: string;
    uid: string;
    name: string;
    groups: string[];
    type?: RoleType; // for creation
}