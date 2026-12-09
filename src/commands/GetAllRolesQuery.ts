import { Role, RoleType } from "../models/API";
import { NERMClient } from "../services/NERMClient";
import { paginator } from "../services/paginator";
import { IRequest, IRequestHandler } from "./interfaces";

export interface GetAllRoles extends IRequest<Role[]>, GetRolesRequest { }

export interface GetRolesRequest {
    forceRefresh?: boolean
    /** NeaccessRole = Portal, NeprofileRole = Lifecycle */
    type?: RoleType
}

const roleCache = new Map<string, Role[]>()


/** Invalidates the cached roles of a tenant (all types) */
export function clearRoleCache(tenantId: string) {
    for (const key of [...roleCache.keys()]) {
        if (key.startsWith(`${tenantId}/`)) {
            roleCache.delete(key)
        }
    }
}

export class GetAllRolesQuery implements IRequestHandler<GetAllRoles, Role[]> {
    public readonly command = "getAllRoles"

    constructor(private tenantId: string, private client: NERMClient) { }

    async handle(request: GetAllRoles): Promise<Role[]> {
        const key = `${this.tenantId}/${request?.type ?? ""}`
        if (!request?.forceRefresh && roleCache.has(key)) {
            return roleCache.get(key)!
        }

        const roles = await paginator(this.client, this.client.getRoles, request?.type ? { type: request.type } : {})
        roleCache.set(key, roles)
        return roles
    }
}
