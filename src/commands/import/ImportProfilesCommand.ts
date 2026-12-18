import * as vscode from 'vscode';
import { NERMClientFactory } from '../../services/NERMClientFactory';
import { ProfileTreeItem } from '../../models/TreeModel';
import { paginator } from '../../services/paginator';
import { chooseFile } from '../../utils/vsCodeHelpers';
import { ProfileImporter } from './ProfileImporter';

export interface TenantChoice {
    id: string
    label: string
    /** Path of folders */
    description?: string
}

/**
 * Import of profiles from a CSV file.
 * - From the tree view: tenant and profile type are implicit
 * - From the explorer or the editor: tenant and profile type are chosen by the user
 */
export class ImportProfilesCommand {
    constructor(
        private readonly clientFactory: NERMClientFactory,
        private readonly getTenants: () => Promise<TenantChoice[]>,
        private readonly getTenantLabel: (tenantId: string) => string) { }

    /** Tree view: right click on a profile type */
    async executeFromTreeView(node: ProfileTreeItem): Promise<void> {
        const tenantId = node?.parentId
        if (!tenantId || !node.profileTypeId) { return }

        const fileUri = await chooseFile('CSV files', 'csv')
        if (fileUri === undefined) { return }

        await this.run(tenantId, this.getTenantLabel(tenantId), node.profileTypeId, node.label, fileUri)
    }

    /** Explorer or editor: right click on a CSV file */
    async executeFromFile(fileUri?: vscode.Uri): Promise<void> {
        fileUri = fileUri ?? vscode.window.activeTextEditor?.document.uri
        if (!fileUri) {
            vscode.window.showErrorMessage("No CSV file selected")
            return
        }

        const tenants = await this.getTenants()
        if (tenants.length === 0) {
            vscode.window.showErrorMessage("No NERM tenant available")
            return
        }
        const tenant = await vscode.window.showQuickPick(tenants, {
            title: "Import profiles (1/2)",
            placeHolder: "To which tenant do you want to import the profiles?",
            matchOnDescription: true
        })
        if (!tenant) { return }

        let profileTypes
        try {
            const client = await this.clientFactory.getClient({ tenantId: tenant.id })
            profileTypes = await paginator(client, client.getProfileTypes, { order: "name" })
        } catch (error: any) {
            vscode.window.showErrorMessage(`Could not get profile types of ${tenant.label}: ${error?.message ?? error}`)
            return
        }
        const profileType = await vscode.window.showQuickPick(
            profileTypes.filter(x => !x.archived).map(x => ({ label: x.name, description: x.category, id: x.id })),
            {
                title: "Import profiles (2/2)",
                placeHolder: "Which profile type?"
            })
        if (!profileType) { return }

        await this.run(tenant.id, tenant.label, profileType.id, profileType.label, fileUri)
    }

    private async run(tenantId: string, tenantLabel: string, profileTypeId: string, profileTypeName: string, fileUri: vscode.Uri) {
        let client
        try {
            client = await this.clientFactory.getClient({ tenantId })
        } catch (error: any) {
            vscode.window.showErrorMessage(error?.message ?? String(error))
            return
        }
        const importer = new ProfileImporter(client, tenantLabel, profileTypeId, profileTypeName, fileUri)
        await importer.importFileWithProgression()
    }
}
