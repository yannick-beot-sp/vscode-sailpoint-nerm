import axios from "axios";
import { extensions } from "vscode";
import { FolderTreeNode, TenantInfo } from "./model";

export const ISC_EXTENSION_ID = "yannick-beot-sp.vscode-sailpoint-identitynow"

export interface Observer<EventType, MessageType> {
    update(t: EventType, message: MessageType): void | Promise<void>;
}

interface iscAPI {
    getRoots: () => Array<TenantInfo | FolderTreeNode>
    getChildren: (id: string | undefined) => Array<TenantInfo | FolderTreeNode> | undefined
    registerTreeUpdate: (o: Observer<string, any>) => void
    getAccessToken: (tenantId: string) => Promise<string>
}

/**
 * Client of the "SailPoint Identity Security Cloud" extension.
 * Gives access to its folders, tenants and to the access tokens (PAT/OAuth).
 */
export class ISCExtensionClient {

    private get api(): iscAPI | undefined {
        return extensions.getExtension(ISC_EXTENSION_ID)?.exports as iscAPI | undefined
    }

    public isAvailable(): boolean {
        return this.api !== undefined
    }

    private getApi(): iscAPI {
        const api = this.api
        if (!api) {
            throw new Error(`Could not get extension ${ISC_EXTENSION_ID}. Please install and activate it.`)
        }
        return api
    }

    public getRoots(): Array<TenantInfo | FolderTreeNode> {
        return this.api?.getRoots() ?? []
    }

    public getChildren(id: string | undefined): Array<TenantInfo | FolderTreeNode> {
        return this.api?.getChildren(id) ?? []
    }

    public register(cb: () => void) {
        // The ISC extension may be activated later: retry on activation
        const ext = extensions.getExtension(ISC_EXTENSION_ID)
        if (!ext) { return }
        const doRegister = () => this.api?.registerTreeUpdate({ update: cb })
        if (ext.isActive) {
            doRegister()
        } else {
            ext.activate().then(() => { doRegister(); cb() }, e => console.error(e))
        }
    }

    public async getAccessToken(tenantId: string): Promise<string> {
        return await this.getApi().getAccessToken(tenantId)
    }

    /**
     * Gets the NERM API URL of an ISC tenant, using the products declared in the tenant.
     * @returns undefined if the tenant has no NERM product
     */
    public async getNermApiUrl(tenant: TenantInfo): Promise<string | undefined> {
        let token: string | undefined
        try {
            token = await this.getAccessToken(tenant.id)
        } catch (error) {
            console.warn(`[NERM] No access token for ISC tenant ${tenant.name}, skipped`, error)
        }
        if (!token) {
            // No need to call the tenant without credentials
            return undefined
        }
        const response = await axios.get<{ products?: Array<{ productName: string, apiUrl?: string | null }> }>(
            `${ISCExtensionClient.getBaseUrl(tenant.tenantName)}/tenant/v1`,
            {
                headers: {
                    Authorization: `Bearer ${token}`,
                    Accept: "application/json",
                    "X-SailPoint-Experimental": "true"
                },
                timeout: 15000
            })
        return response.data?.products?.find(x => x.productName === "ne")?.apiUrl ?? undefined
    }

    private static getBaseUrl(tenantName: string): string {
        if (tenantName.indexOf('.') > 0) {
            if (tenantName.includes('.identitysoon.com')) {
                return tenantName.replace(/([a-z0-9][a-z0-9-]+)\.(.*)/, "https://$1.api.cloud.sailpoint.com");
            }
            return tenantName.replace(/([a-z0-9][a-z0-9-]+)\.(.*)/, "https://$1.api.$2");
        }
        return `https://${tenantName}.api.identitynow.com`;
    }
}
