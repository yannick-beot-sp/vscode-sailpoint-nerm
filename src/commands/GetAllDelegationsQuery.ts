import { Delegation, GetDelegationsRequest } from "../models/API";
import { NERMClient } from "../services/NERMClient";
import { paginator } from "../services/paginator";
import { IRequest, IRequestHandler } from "./interfaces";

export interface GetDelegations extends IRequest<Delegation[]>, GetDelegationsRequest { }

export class GetAllDelegationsQuery implements IRequestHandler<GetDelegationsRequest, Delegation[]> {
    public readonly command = "getAllDelegations"

    constructor(private client: NERMClient) {
    }

    async handle(request: GetDelegations): Promise<Delegation[]> {
        return await paginator(this.client, this.client.getDelegations, request)
    }
}
