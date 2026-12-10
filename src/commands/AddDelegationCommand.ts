import { AddDelegationRequest, Delegation } from "../models/API";
import { NERMClient } from "../services/NERMClient";
import { IRequest, IRequestHandler } from "./interfaces";

export interface AddDelegationQuery extends IRequest<Delegation>, AddDelegationRequest { }

export class AddDelegationCommand implements IRequestHandler<AddDelegationQuery, Delegation> {
    public readonly command = "addDelegation"

    constructor(private client: NERMClient) { }

    async handle(request: AddDelegationQuery): Promise<Delegation> {
        return await this.client.addDelegation(request)
    }
}
