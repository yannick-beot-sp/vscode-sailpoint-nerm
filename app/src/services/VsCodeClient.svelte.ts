import type { NewUser, User } from "src/model/User";
import type { Client } from "./Client";
import { messageHandler } from "./MessageHandler";
import { Messenger } from "./Messenger";
import type { NewRole, Role, RoleType } from "src/model/Role";
import type { UserRolePair } from "src/model/UserRolePair";
import type { NewUserRolePair } from "src/model/NewUserRolePair";
import type { ColumnFiltersState, PaginationState, SortingState, VisibilityState } from "@tanstack/table-core";
import type { Delegation, NewDelegation } from "src/model/Delegation";
import type { Profile } from "src/model/Profile";
import type { Attribute } from "src/model/Attribute";


interface State {
    data?: any[]
    paginationState?: PaginationState
    sortingState?: SortingState
    globalFilter?: string
    columnFilters?: ColumnFiltersState

}

export class VsCodeClient implements Client {
    async addUserRolePairings(args: NewUserRolePair[]): Promise<UserRolePair[]> {
        return await messageHandler.request<UserRolePair[]>("addUserRolePairings", {
            user_roles: args
        })
    }

    async removeUserRolePairing(id: string): Promise<void> {
        await messageHandler.request<UserRolePair[]>("removeRoleFromUser", { id })
    }

    async getUserRolePairings(args: { user_id?: string; role_id?: string; }): Promise<UserRolePair[]> {
        return await messageHandler.request<UserRolePair[]>("getAllUserRolePairings", args)
    }

    async getDelegations(args: { delegator_id?: string; delegate_id?: string; }): Promise<Delegation[]> {
        return await messageHandler.request<Delegation[]>("getAllDelegations", args)
    }

    async addDelegation(delegation: NewDelegation): Promise<Delegation> {
        return await messageHandler.request<Delegation>("addDelegation", { delegation })
    }

    async removeDelegation(id: string): Promise<void> {
        await messageHandler.request<void>("removeDelegation", { id })
    }

    async getRoles(forceRefresh?: boolean, type?: RoleType): Promise<Role[]> {
        return await messageHandler.request<Role[]>("getAllRoles", { forceRefresh, type })
    }

    async createRole(role: NewRole): Promise<Role> {
        return await messageHandler.request<Role>("createRole", $state.snapshot(role))
    }

    async getUsers(forceRefresh?: boolean): Promise<User[]> {
        return await messageHandler.request<User[]>("getUsers", { forceRefresh })
    }

    async createUser(user: NewUser): Promise<User> {
        return await messageHandler.request<User>("createUser", $state.snapshot(user))
    }

    async updateUser(user: User): Promise<User> {
        return await messageHandler.request<User>("updateUser", user)
    }

    async deleteUser(id: string): Promise<void> {
        await messageHandler.request<User>("deleteUser", { id })
    }

    async getTableVisibilityState(tableName: string): Promise<Record<string, boolean> | undefined> {
        return await messageHandler.request<Record<string, boolean> | undefined>("getTableVisibilityState", { tableName })
    }
    async setTableVisibilityState(tableName: string, visibilityState: VisibilityState): Promise<void> {
        await messageHandler.request<void>("setTableVisibilityState", {
            tableName,
            visibilityState: $state.snapshot(visibilityState)
        })
    }

    setPaginationState(paginationState: PaginationState): void {
        const tmpstate = Messenger.getState() as State
        const newstate: State = {
            ...tmpstate,
            paginationState
        }
        Messenger.setState(newstate)
    }

    getPaginationState(): PaginationState | undefined {
        const tmpstate = Messenger.getState() as State
        return tmpstate?.paginationState
    }

    setSortingState(sortingState: SortingState): void {
        const tmpstate = Messenger.getState() as State
        const newstate: State = {
            ...tmpstate,
            sortingState
        }
        Messenger.setState(newstate)
    }

    getSortingState(): SortingState | undefined {
        const tmpstate = Messenger.getState() as State
        return tmpstate?.sortingState
    }

    setData<T>(data: T[]): void {
        const tmpstate = Messenger.getState() as State
        const newstate: State = {
            ...tmpstate,
            data
        }
        Messenger.setState(newstate)
    }

    getData<T>(): T[] | undefined {
        const tmpstate = Messenger.getState() as State
        return tmpstate?.data
    }

    setGlobalFilter(globalFilter: string): void {
        const tmpstate = Messenger.getState() as State
        const newstate: State = {
            ...tmpstate,
            globalFilter
        }
        Messenger.setState(newstate)
    }

    getGlobalFilter(): string | undefined {
        const tmpstate = Messenger.getState() as State
        return tmpstate?.globalFilter
    }

    async setColumnFiltersState(tableName: string, filter: ColumnFiltersState): Promise<void> {
        await messageHandler.request<void>("setColumnFiltersState", {
            tableName,
            columnFiltersState: $state.snapshot(filter)
        })
    }

    async getColumnFiltersState(tableName: string): Promise<ColumnFiltersState | undefined> {
        return await messageHandler.request<ColumnFiltersState | undefined>("getColumnFiltersState", { tableName })
    }

    async getAttributes(forceRefresh?: boolean): Promise<Attribute[]> {
        return await messageHandler.request<Attribute[]>("getAllAttributes", { forceRefresh })
    }

    async getProfiles(profileTypeId: string, forceRefresh?: boolean): Promise<Profile[]> {
        return await messageHandler.request<Profile[]>("getAllProfiles", { profileTypeId, forceRefresh })
    }

    async deleteProfile(id: string): Promise<void> {
        await messageHandler.request<User>("deleteProfile", { id })
    }

    async updateProfile(profile: Profile): Promise<Profile> {
        return await messageHandler.request<Profile>("updateProfile", profile)
    }

    async open(uri: string): Promise<void> {
        await messageHandler.request<void>("openWebView", uri)
    }
}