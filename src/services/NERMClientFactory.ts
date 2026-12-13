import axios from "axios";
import { NERMClient } from "./NERMClient";
import { TenantService } from "./TenantService";
import { ISCExtensionClient } from "../iscextension/iscextension-client";
import { TreeService } from "./TreeService";
import { onErrorResponse, onRequest, onResponse } from "../utils/axiosInterceptors";

export type GetClientRequest = { tenantId: string } | { baseUrl: string, token: string }

export class NERMClientFactory {
    constructor(
        private readonly treeService: TreeService,
        private readonly tenantService: TenantService,
        private readonly iscExtensionClient: ISCExtensionClient = new ISCExtensionClient()) { }


    public async getClient(params: GetClientRequest): Promise<NERMClient> {
        let baseUrl: string | undefined
        let getToken: () => Promise<string>
        if ("tenantId" in params) {
            const tenantId = params.tenantId
            const config = this.treeService.get(tenantId)
            baseUrl = config?.baseUrl
            if (baseUrl === undefined) {
                throw new Error(`Invalid tenant ID ${tenantId}`);
            }
            if (config?.authType === "isc") {
                const iscTenantId = config.iscTenantId
                if (!iscTenantId) {
                    throw new Error(`Invalid tenant ${tenantId}: missing ISC tenant`);
                }
                getToken = () => this.iscExtensionClient.getAccessToken(iscTenantId)
            } else {
                const token = await this.tenantService.get(tenantId)
                if (token === undefined) {
                    throw new Error(`Invalid tenant ID ${tenantId}`);
                }
                getToken = async () => token
            }
        } else {
            baseUrl = params.baseUrl
            getToken = async () => params.token
        }

        const instance = axios.create({
            baseURL: baseUrl,
            headers: {
                'Accept': 'application/json'
            }
        });
        instance.defaults.headers.post['Content-Type'] = 'application/json';

        // Token is resolved for each request: tokens from ISC (PAT/OAuth) expire and are renewed by the ISC extension
        instance.interceptors.request.use(async (config) => {
            config.headers.set('Authorization', `Bearer ${await getToken()}`)
            return config
        });
        instance.interceptors.request.use(
            onRequest);
        instance.interceptors.response.use(
            onResponse,
            onErrorResponse
        );

        return new NERMClient(instance)
    }
}
