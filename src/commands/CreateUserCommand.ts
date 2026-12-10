import { NewUser, User } from "../models/API";
import { NERMClient } from "../services/NERMClient";
import { IRequest, IRequestHandler } from "./interfaces";

export interface CreateUserRequest extends IRequest<User>, NewUser { }

export class CreateUserCommand implements IRequestHandler<CreateUserRequest, User> {
    public readonly command = "createUser"

    constructor(private client: NERMClient) { }

    async handle(request: CreateUserRequest): Promise<User> {
        const { command, ...user } = request as CreateUserRequest & { command?: string }
        return await this.client.createUser({ user })
    }
}
