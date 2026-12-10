import { RemoveDelegationRequest } from "../models/API";
import { NERMClient } from "../services/NERMClient";
import { IRequest, IRequestHandler } from "./interfaces";

export interface RemoveDelegationQuery extends IRequest<void>, RemoveDelegationRequest { }

export class RemoveDelegationCommand implements IRequestHandler<RemoveDelegationQuery, void> {
    public readonly command = "removeDelegation"

    constructor(private client: NERMClient) { }

    async handle(request: RemoveDelegationQuery): Promise<void> {
        await this.client.removeDelegation(request)
    }
}
