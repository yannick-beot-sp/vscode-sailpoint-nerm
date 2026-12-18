import * as vscode from 'vscode';
import * as constants from './constants';
import { IStoredNode, TreeService } from './services/TreeService';
import { BaseTreeItem, FolderTreeItem, IscFolderTreeItem, IscTenantTreeItem, LinkTreeItem, ProfileTreeItem, RolesTreeItem, TenantTreeItem, UsersTreeItem } from './models/TreeModel';
import { TreeConvert } from './services/TreeConvert';
import { TenantService } from './services/TenantService';
import { isBlank, isEmpty } from './utils/stringUtils';
import { NERMClientFactory } from './services/NERMClientFactory';
import { NERMClient } from './services/NERMClient';
import { RoleImporter, UserImporter } from './commands/import/UserRoleImporters';
import { chooseFile, confirm } from './utils/vsCodeHelpers';
import { Panel } from './Panel';
import { ProfilesExporter, RolesExporter, UsersExporter } from './commands/export/Exporters';
import { ImportProfilesCommand, TenantChoice } from './commands/import/ImportProfilesCommand';
import { ISCExtensionClient } from './iscextension/iscextension-client';
import { FolderTreeNode, TenantInfo, isTenantInfo } from './iscextension/model';

export class NERMView implements vscode.TreeDataProvider<BaseTreeItem>, vscode.TreeDragAndDropController<BaseTreeItem> {
    private _onDidChangeTreeData: vscode.EventEmitter<(BaseTreeItem | undefined)[] | undefined> = new vscode.EventEmitter<BaseTreeItem[] | undefined>();
    // We want to use an array as the event type, but the API for this is currently being finalized. Until it's finalized, use any.
    public onDidChangeTreeData: vscode.Event<any> = this._onDidChangeTreeData.event;
    dropMimeTypes: readonly string[] = [constants.DROP_MIME_TYPE];
    dragMimeTypes: readonly string[] = ["text/uri-list"];
    // Keep track of any nodes we create so that we can re-use the same objects.
    private nodes: Map<string, BaseTreeItem> = new Map();

    private readonly treeService: TreeService
    private readonly tenantService: TenantService
    private readonly clientFactory: NERMClientFactory
    private readonly iscExtensionClient = new ISCExtensionClient()
    private readonly iscNermUrls = new Map<string, Promise<string | undefined>>()

    private readonly extensionUri: vscode.Uri

    ////////////////////////////////
    //#region Constructor
    ////////////////////////////////

    constructor(context: vscode.ExtensionContext) {

        context.subscriptions.push(
            vscode.commands.registerCommand(constants.NEW_FOLDER_ROOT, async () => {
                await this.newFolder()
            }));
        context.subscriptions.push(
            vscode.commands.registerCommand(constants.NEW_FOLDER, this.newFolder, this));

        context.subscriptions.push(
            vscode.commands.registerCommand(constants.NEW_TENANT_ROOT, async () => {
                await this.newTenant()
            }));
        context.subscriptions.push(
            vscode.commands.registerCommand(constants.NEW_TENANT, this.newTenant, this));

        context.subscriptions.push(
            vscode.commands.registerCommand(constants.RENAME, this.rename, this));
        context.subscriptions.push(
            vscode.commands.registerCommand(constants.REFRESH, (node?: BaseTreeItem) => { this.iscNermUrls.clear(); this.refresh(node) }));
        context.subscriptions.push(
            vscode.commands.registerCommand(constants.REMOVE, this.remove, this));

        context.subscriptions.push(
            vscode.commands.registerCommand(constants.OPEN_WEBVIEW, this.openWebview, this));

        context.subscriptions.push(
            vscode.commands.registerCommand(constants.COPY_PROFILE_TYPE_ID, this.copyProfileTypeId, this));

        context.subscriptions.push(
            vscode.commands.registerCommand(constants.EXPORT_USERS_VIEW, (node: UsersTreeItem) =>
                node instanceof UsersTreeItem && this.exportCsv(node, (factory, options) => new UsersExporter(factory, options))));
        context.subscriptions.push(
            vscode.commands.registerCommand(constants.EXPORT_ROLES_VIEW, (node: RolesTreeItem) =>
                node instanceof RolesTreeItem && this.exportCsv(node, (factory, options) => new RolesExporter(factory, options))));
        context.subscriptions.push(
            vscode.commands.registerCommand(constants.EXPORT_PROFILES_VIEW, (node: ProfileTreeItem) =>
                node instanceof ProfileTreeItem && this.exportCsv(node, (factory, options) => new ProfilesExporter(
                    factory, options, { id: node.profileTypeId, name: node.label }))));

        context.subscriptions.push(
            vscode.window.createTreeView(
                constants.VIEW_CONTAINER_ID,
                { treeDataProvider: this, showCollapseAll: true, canSelectMany: false, dragAndDropController: this })
        );

        this.treeService = new TreeService(context.globalState)
        this.tenantService = new TenantService(context.secrets)
        this.clientFactory = new NERMClientFactory(this.treeService, this.tenantService)
        this.extensionUri = context.extensionUri

        const importProfilesCommand = new ImportProfilesCommand(
            this.clientFactory,
            () => this.getAllTenants(),
            (tenantId) => this.treeService.get(tenantId)?.label ?? tenantId)
        context.subscriptions.push(
            vscode.commands.registerCommand(constants.IMPORT_PROFILES_VIEW,
                (node: ProfileTreeItem) => importProfilesCommand.executeFromTreeView(node)));
        context.subscriptions.push(
            vscode.commands.registerCommand(constants.IMPORT_USERS_VIEW, (node: UsersTreeItem) =>
                node instanceof UsersTreeItem && this.importCsv(node, (client, label, file) => new UserImporter(client, label, file))));
        context.subscriptions.push(
            vscode.commands.registerCommand(constants.IMPORT_ROLES_VIEW, (node: RolesTreeItem) =>
                node instanceof RolesTreeItem && this.importCsv(node, (client, label, file) => new RoleImporter(client, label, file))));
        context.subscriptions.push(
            vscode.commands.registerCommand(constants.IMPORT_PROFILES_EXPLORER,
                (uri?: vscode.Uri) => importProfilesCommand.executeFromFile(uri)));

        this.iscExtensionClient.register(() => this.refresh())
    }

    ////////////////////////////////
    //#endregion Constructor
    ////////////////////////////////

    ////////////////////////////////
    //#region Tree data provider 
    ////////////////////////////////

    public async getChildren(element?: BaseTreeItem): Promise<BaseTreeItem[]> {
        let nodes: IStoredNode[] = []
        if (element instanceof IscFolderTreeItem) {
            return await this._toIscItems(this.iscExtensionClient.getChildren(element.id), element.id)
        }
        if (element) {
            if (element.getChildren) {
                return await element.getChildren(this.clientFactory)
            } else {
                nodes = this.treeService.getChildren(element.id!)
            }
        } else {
            // Same folders and tenants as the ISC extension (only those having NERM), then the local ones (API key)
            const iscRoots = await this._toIscItems(this.iscExtensionClient.getRoots(), undefined)
            const localRoots = this.treeService.getRoots().map(x => this._getNode(x.id, x))
            return [...iscRoots, ...localRoots]
        }
        return nodes?.map(x => this._getNode(x.id, x)) ?? []
    }

    public getTreeItem(element: BaseTreeItem): vscode.TreeItem {
        return element;
    }

    public getParent(element: BaseTreeItem): BaseTreeItem | undefined {
        if (element.parentId && (this.nodes.has(element.parentId) || this.treeService.get(element.parentId))) {
            return this._getNode(element.parentId)
        }
        return undefined
    }


    dispose(): void {
        // nothing to dispose
    }
    ////////////////////////////////
    //#endregion Tree data provider 
    ////////////////////////////////

    /////////////////////////////////////
    //#region Drag and drop controller
    /////////////////////////////////////

    public async handleDrop(target: BaseTreeItem | undefined, sources: vscode.DataTransfer, _token: vscode.CancellationToken): Promise<void> {
        const transferItem = sources.get(constants.DROP_MIME_TYPE);
        if (!transferItem) {
            return;
        }

        const treeItems: BaseTreeItem[] = transferItem.value;
        for (const item of treeItems) {
            const node = this.treeService.get(item.id!)
            if (node === undefined) {
                return
            }
            node.parentId = target?.id
            this._addNode(
                node,
                target?.parentId ? this._getNode(target?.parentId) : undefined) // try to get parentid for refresh
        }

    }

    public async handleDrag(source: BaseTreeItem[], treeDataTransfer: vscode.DataTransfer, _token: vscode.CancellationToken): Promise<void> {
        source = source.filter(x => x instanceof TenantTreeItem || x instanceof FolderTreeItem)
        if (source && source.length > 0) {
            treeDataTransfer.set(constants.DROP_MIME_TYPE, new vscode.DataTransferItem(source));
        }
    }

    /////////////////////////////////////
    //#endregion Drag and drop controller
    /////////////////////////////////////

    /////////////////////
    //#region Commands
    /////////////////////

    public async rename(element: BaseTreeItem): Promise<void> {
        const name = await vscode.window.showInputBox({
            title: "Rename",
            placeHolder: "folder name",
            value: element.label
        });

        if (isBlank(name)) {
            return
        }
        const node = this.treeService.get(element.id!)
        if (node === undefined) {
            return
        }
        node.label = name!.trim()
        this._addNode(
            node,
            element.parentId ? this._getNode(element.parentId) : undefined) // try to get parentid for refresh
    }

    public async newFolder(element?: BaseTreeItem): Promise<void> {
        const folderName = await vscode.window.showInputBox({ title: "New folder", placeHolder: "folder name" });
        if (!folderName) {
            return;
        }

        await this._addNode({
            id: crypto.randomUUID(),
            parentId: element?.id,
            label: folderName,
            type: "FOLDER"
        }, element)
    }

    public async newTenant(element?: BaseTreeItem): Promise<void> {
        let tenantDisplayName = await vscode.window.showInputBox({ title: "New Tenant (1/3)", placeHolder: "display name" });
        tenantDisplayName = tenantDisplayName?.trim()
        if (isEmpty(tenantDisplayName)) {
            return;
        }

        let baseUrl = await vscode.window.showInputBox({
            ignoreFocusOut: true,
            placeHolder: 'https://companyname.nonemployee.com/api',
            prompt: "Enter the base URL",
            title: 'New Tenant (2/3)',
            validateInput: text => {

                const regex = new RegExp('^https:\/\/[-a-zA-Z0-9@:%._\+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\\b([-a-zA-Z0-9()@:%_\+.~#?&\/=]*)$');
                if (regex.test(text)) {
                    return null;
                }
                return "Invalid base URL";
            }
        });
        if (baseUrl === undefined) { return }
        baseUrl = baseUrl.endsWith('/') ? baseUrl : baseUrl + '/';

        const apiKey = await vscode.window.showInputBox({
            password: true,
            ignoreFocusOut: true,
            placeHolder: '***',
            prompt: 'Enter the API key.',
            title: 'New Tenant (3/3)',
            validateInput: text => {
                const regex = new RegExp('^([a-f0-9]{32})|(ne-[A-Za-z0-9]+)$');
                if (regex.test(text)) {
                    return null;
                }
                return "Invalid API key";
            }
        });
        if (apiKey === undefined) { return }

        const client = await this.clientFactory.getClient({
            baseUrl,
            token: apiKey
        })

        try {
            await client.testConnection()
        } catch (error) {
            console.error(error);
            vscode.window.showErrorMessage(`Could not create tenant ${tenantDisplayName}: ${error}`)
            return
        }


        const randomUUID = crypto.randomUUID()
        await this.tenantService.addOrUpdate(randomUUID, apiKey)

        await this._addNode({
            id: randomUUID,
            parentId: element?.id,
            label: tenantDisplayName!,
            type: "TENANT",
            baseUrl: baseUrl,
            authType: "apiKey"
        }, element)
        vscode.window.showInformationMessage(`Tenant ${tenantDisplayName} successfully added`)
    }

    public async openWebview(element: LinkTreeItem | string): Promise<void> {
        let tenantId, path, label, profileTypeId;

        if (typeof element === "string") {
            // expecting element like "{tenantId}/profiles/7aff2a20-c3e9-4b77-87cb-147deb744227/e007bcc4-f041-401b-b5f9-845301d46999"
            const firstSlashIndex = element.indexOf('/');

            if (firstSlashIndex === -1) {
                // Case: No slash found 
                tenantId = element;
                path = '';
            } else {
                // Case: Slash found
                tenantId = element.slice(0, firstSlashIndex); // Get the part before the first slash
                path = element.slice(firstSlashIndex);      // Get the part from the first slash onwards
                const segments = path.split('/'); // Result: ['', 'profiles', '7aff2a20-c3e9-4b77-87cb-147deb744227', 'e007bcc4-f041-401b-b5f9-845301d46999']
                profileTypeId = segments.length >= 3 ? segments[2] : undefined
            }

        } else {
            tenantId = element.parentId!
            path = element.path
            label = element.label
        }
        const tenantInfo = this.treeService.get(tenantId)

        if (!tenantInfo) { return }

        const client = await this.clientFactory.getClient({ tenantId })

        if (profileTypeId) {
            const profileType = await client.getProfileType(profileTypeId)
            label = profileType.name
        }

        if(!label) {
            throw new Error("Could not find profile type");
            
        }
        Panel.createOrShow({
            tenantId,
            tenantLabel: tenantInfo.label,
            path,
            label,
            client,
            extensionUri: this.extensionUri,
            treeService: this.treeService
        })
    }

    public async copyProfileTypeId(element: ProfileTreeItem): Promise<void> {
        if (!element?.profileTypeId) { return }
        await vscode.env.clipboard.writeText(element.profileTypeId)
    }

    refresh(node?: BaseTreeItem): void {
        console.log('> ISCDataProvider.refresh');
        if (node) {
            this._onDidChangeTreeData.fire([node]);
        } else {
            this._onDidChangeTreeData.fire(undefined);
        }
    }

    async remove(node: BaseTreeItem): Promise<void> {
        if (!(await confirm(`Are you sure you want to remove ${node.label}${node instanceof FolderTreeItem ? " and all its content" : ""}?`))) {
            console.log("< remove. Not confirmed");
            return
        }

        const storedNode = this.treeService.get(node.id!)
        if (!storedNode) { return }
        this._removeNode(storedNode)
        this.refresh(node?.parentId ? this._getNode(node?.parentId) : undefined)

    }
    private async _removeNode(node: IStoredNode) {
        if (node.type === "TENANT") {
            this.tenantService.remove(node.id)
            this.treeService.remove(node.id)
        } else {
            // FOLDER
            const children = this.treeService.getChildren(node.id)
            if (children) {
                for (const child of children) {
                    this._removeNode(child)
                }
            }
            this.treeService.remove(node.id)
        }
    }

    /////////////////////
    //#endregion Commands
    /////////////////////

    /////////////////////////////
    //#region Private methods
    /////////////////////////////

    private async importCsv(
        node: LinkTreeItem | undefined,
        create: (client: NERMClient, tenantLabel: string, file: vscode.Uri) => { importFileWithProgression(): Promise<void> }
    ): Promise<void> {
        const tenantId = node?.parentId
        if (!tenantId) { return }
        const fileUri = await chooseFile('CSV files', 'csv')
        if (fileUri === undefined) { return }
        let client: NERMClient
        try {
            client = await this.clientFactory.getClient({ tenantId })
        } catch (error: any) {
            vscode.window.showErrorMessage(error?.message ?? String(error))
            return
        }
        await create(client, this.treeService.get(tenantId)?.label ?? tenantId, fileUri).importFileWithProgression()
    }

    private async exportCsv(
        node: LinkTreeItem | undefined,
        create: (factory: NERMClientFactory, options: { tenantId: string, tenantLabel: string, tenantHost?: string }) => { execute(): Promise<void> }
    ): Promise<void> {
        const tenantId = node?.parentId
        if (!tenantId) { return }
        const tenant = this.treeService.get(tenantId)
        let tenantHost: string | undefined
        try { tenantHost = tenant?.baseUrl ? new URL(tenant.baseUrl).hostname : undefined } catch { /* ignore */ }
        await create(this.clientFactory, {
            tenantId,
            tenantLabel: tenant?.label ?? tenantId,
            tenantHost
        }).execute()
    }

    /**
     * Lists all the tenants (local ones and the ones of the ISC extension having NERM)
     */
    private async getAllTenants(): Promise<TenantChoice[]> {
        const result: TenantChoice[] = []

        const visitIsc = async (nodes: Array<TenantInfo | FolderTreeNode>, path: string[]): Promise<void> => {
            await Promise.all(nodes.map(async x => {
                if (isTenantInfo(x)) {
                    if (await this._getNermUrl(x)) {
                        result.push({ id: x.id, label: x.name, description: path.join(" / ") || undefined })
                    }
                } else {
                    await visitIsc(x.children ?? this.iscExtensionClient.getChildren(x.id), [...path, x.name])
                }
            }))
        }
        await visitIsc(this.iscExtensionClient.getRoots(), [])

        const visitLocal = (nodes: IStoredNode[], path: string[]) => {
            for (const x of nodes) {
                if (x.type === "TENANT") {
                    result.push({ id: x.id, label: x.label, description: path.join(" / ") || undefined })
                } else {
                    visitLocal(this.treeService.getChildren(x.id), [...path, x.label])
                }
            }
        }
        visitLocal(this.treeService.getRoots(), [])

        return result.sort((a, b) => a.label.localeCompare(b.label))
    }

    /**
     * Converts nodes of the ISC extension. Tenants are checked in parallel and
     * only the ones with NERM are kept. Folders without NERM tenant are hidden.
     */
    private async _toIscItems(nodes: Array<TenantInfo | FolderTreeNode>, parentId: string | undefined): Promise<BaseTreeItem[]> {
        const items = await Promise.all(nodes.map(async (x): Promise<BaseTreeItem | undefined> => {
            if (isTenantInfo(x)) {
                const baseUrl = await this._getNermUrl(x)
                if (!baseUrl) { return undefined }
                const item = new IscTenantTreeItem({ id: x.id, label: x.name, parentId, baseUrl })
                this.nodes.set(x.id, item)
                return item
            }
            if (!(await this._hasNerm(x))) { return undefined }
            const item = new IscFolderTreeItem({ id: x.id, label: x.name, parentId })
            this.nodes.set(x.id, item)
            return item
        }))
        return items.filter((x): x is BaseTreeItem => x !== undefined)
    }

    private async _hasNerm(folder: FolderTreeNode): Promise<boolean> {
        const children = folder.children ?? this.iscExtensionClient.getChildren(folder.id)
        const results = await Promise.all(children.map(async x =>
            isTenantInfo(x) ? !!(await this._getNermUrl(x)) : await this._hasNerm(x)))
        return results.some(x => x)
    }

    /**
     * Gets (and caches) the NERM URL of an ISC tenant and registers the corresponding node
     * so that authentication, table states, etc. work like for any other tenant.
     */
    private _getNermUrl(tenant: TenantInfo): Promise<string | undefined> {
        let promise = this.iscNermUrls.get(tenant.id)
        if (!promise) {
            promise = (async () => {
                try {
                    const apiUrl = await this.iscExtensionClient.getNermApiUrl(tenant)
                    if (!apiUrl) { return undefined }
                    const baseUrl = apiUrl.endsWith('/') ? apiUrl : apiUrl + '/'
                    const existing = this.treeService.get(tenant.id)
                    if (existing?.baseUrl !== baseUrl || existing?.label !== tenant.name) {
                        await this.treeService.addOrUpdate({
                            ...existing,
                            id: tenant.id,
                            label: tenant.name,
                            type: "TENANT",
                            baseUrl,
                            authType: "isc",
                            iscTenantId: tenant.id,
                            iscManaged: true
                        })
                    }
                    return baseUrl
                } catch (error) {
                    console.error(`Could not get NERM URL for ISC tenant ${tenant.name}`, error)
                    this.iscNermUrls.delete(tenant.id) // do not cache failures
                    return undefined
                }
            })()
            this.iscNermUrls.set(tenant.id, promise)
        }
        return promise
    }

    async _addNode(node: IStoredNode, parent: BaseTreeItem | undefined) {
        await this.treeService.addOrUpdate(node)
        this.nodes.set(node.id, TreeConvert.toTreeItem(node))
        this.refresh(parent)
    }

    _getNode(key: string, node?: IStoredNode): BaseTreeItem {

        if (this.nodes.has(key)) {
            return this.nodes.get(key)!
        }
        if (node === undefined) {
            node = this.treeService.get(key)
        }
        const treeItem = TreeConvert.toTreeItem(node!)
        this.nodes.set(key, treeItem)
        return treeItem;
    }
    /////////////////////////////
    //#endregion Private methods
    /////////////////////////////
}