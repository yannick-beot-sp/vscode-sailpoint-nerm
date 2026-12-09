import { NewRole, Role } from "../models/API";
import { NERMClient } from "../services/NERMClient";
import { clearRoleCache } from "./GetAllRolesQuery";
import { IRequest, IRequestHandler } from "./interfaces";

export interface CreateRoleRequest extends IRequest<Role>, NewRole { }

export class CreateRoleCommand implements IRequestHandler<CreateRoleRequest, Role> {
    public readonly command = "createRole"

    constructor(private tenantId: string, private client: NERMClient) { }

    async handle(request: CreateRoleRequest): Promise<Role> {
        const role = await this.client.createRole({
            role: {
                name: request.name,
                uid: request.uid,
                type: request.type,
                groups: request.groups ?? []
            }
        })
        clearRoleCache(this.tenantId)
        return role
    }
}
