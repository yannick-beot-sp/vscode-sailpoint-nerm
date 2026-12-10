export type Delegation = {
    id: string;
    /** user who delegates */
    delegator_id: string;
    /** user who receives the delegation */
    delegate_id: string;
    expiration?: string;
    expired?: boolean;
}

export type NewDelegation = {
    delegator_id: string;
    delegate_id: string;
    expiration?: string;
}
