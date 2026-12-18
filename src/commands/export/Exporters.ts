import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { Attribute, Profile, ProfileType, Role, User } from '../../models/API';
import { NERMClient } from '../../services/NERMClient';
import { NERMClientFactory } from '../../services/NERMClientFactory';
import { paginator } from '../../services/paginator';
import { PathContext, PathProposer } from '../../services/PathProposer';
import { toCsvLine, CsvValue } from '../../utils/csv';
import { isBlank } from '../../utils/stringUtils';
import { CSV_MULTIVALUE_SEPARATOR } from '../import/ProfileImporter';

const UTF8_BOM = "\uFEFF"

type Progress = vscode.Progress<{ message?: string, increment?: number }>

interface ExportContext {
    client: NERMClient
    task: Progress
    token: vscode.CancellationToken
}

interface ExportOptions {
    tenantId: string
    tenantLabel: string
    tenantHost?: string
}

/**
 * Asks for the output file, asks for confirmation if it already exists
 */
async function askFile(prompt: string, proposedFile: string): Promise<string | undefined> {
    const target = await vscode.window.showInputBox({
        ignoreFocusOut: true,
        value: proposedFile,
        prompt
    })
    if (target === undefined || isBlank(target)) { return undefined }
    if (fs.existsSync(target)) {
        const answer = await vscode.window.showWarningMessage(
            `File ${target} already exists. Do you want to overwrite it?`,
            { modal: true }, "Yes")
        if (answer !== "Yes") { return undefined }
    }
    return target
}

abstract class BaseExporter {
    protected abstract readonly objectType: string
    protected abstract readonly prompt: string
    protected abstract getProposedPath(context: PathContext): string
    /** Writes the CSV rows. Returns the header and the lines */
    protected abstract getRows(ctx: ExportContext): Promise<CsvValue[][]>

    constructor(
        protected readonly clientFactory: NERMClientFactory,
        protected readonly options: ExportOptions,
        protected readonly objectName?: string) { }

    public async execute(): Promise<void> {
        const filePath = await askFile(this.prompt, this.getProposedPath({
            tenantLabel: this.options.tenantLabel,
            tenantHost: this.options.tenantHost,
            objectName: this.objectName
        }))
        if (!filePath) { return }

        let client: NERMClient
        try {
            client = await this.clientFactory.getClient({ tenantId: this.options.tenantId })
        } catch (error: any) {
            vscode.window.showErrorMessage(error?.message ?? String(error))
            return
        }

        try {
            const count = await vscode.window.withProgress({
                location: vscode.ProgressLocation.Notification,
                title: `Exporting ${this.objectType} from ${this.options.tenantLabel}...`,
                cancellable: true
            }, async (task, token) => {
                const rows = await this.getRows({ client, task, token })
                if (token.isCancellationRequested) { return undefined }
                fs.mkdirSync(path.dirname(filePath), { recursive: true })
                fs.writeFileSync(filePath, UTF8_BOM + rows.map(x => toCsvLine(x)).join("\n") + "\n", { encoding: "utf8" })
                return rows.length - 1
            })
            if (count === undefined) { return }
            const answer = await vscode.window.showInformationMessage(
                `Successfully exported ${count} ${this.objectType} from ${this.options.tenantLabel}`, "Open")
            if (answer === "Open") {
                await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(vscode.Uri.file(filePath)))
            }
        } catch (error: any) {
            vscode.window.showErrorMessage(`Could not export ${this.objectType}: ${error?.response?.data?.error ?? error?.message ?? error}`)
        }
    }
}

export class UsersExporter extends BaseExporter {
    protected readonly objectType = "users"
    protected readonly prompt = "Enter the file to save the CSV for user export"
    protected getProposedPath(context: PathContext) { return PathProposer.getUsersReportFilename(context) }

    protected async getRows({ client, task }: ExportContext): Promise<CsvValue[][]> {
        task.report({ message: "Loading users..." })
        const users: User[] = await paginator(client, client.getUsers, { order: "name" })
        return [
            ["name", "login", "email", "type", "title", "status", "locale", "preferred_language", "group_strings"],
            ...users.map(u => [u.name, u.login, u.email, u.type, u.title, u.status, u.locale, u.preferred_language, u.group_strings])
        ]
    }
}

export class RolesExporter extends BaseExporter {
    protected readonly objectType = "roles"
    protected readonly prompt = "Enter the file to save the CSV for role export"
    protected getProposedPath(context: PathContext) { return PathProposer.getRolesReportFilename(context) }

    protected async getRows({ client, task }: ExportContext): Promise<CsvValue[][]> {
        task.report({ message: "Loading roles..." })
        const roles: Role[] = await paginator(client, client.getRoles, { order: "name" })
        return [
            ["name", "uid", "type", "groups"],
            ...roles.map(r => [r.name, r.uid, r.type, (r.groups ?? []).join(CSV_MULTIVALUE_SEPARATOR)])
        ]
    }
}

const PROFILE_REF: Attribute["type"][] = ["ProfileSelectAttribute", "ProfileSearchAttribute"]
const USER_REF: Attribute["type"][] = [
    "ContributorSearchAttribute", "ContributorSelectAttribute",
    "OwnerSearchAttribute", "OwnerSelectAttribute"
]
const MULTI_BY_NATURE: Attribute["type"][] = ["CheckBoxesAttribute", "TagsAttribute"]

/**
 * Exports the profiles of a profile type. The columns are the uids of the attributes, so that the file can be re-imported.
 * References to profiles and users are exported as names and logins.
 */
export class ProfilesExporter extends BaseExporter {
    protected readonly objectType = "profiles"
    protected readonly prompt = "Enter the file to save the CSV for profile export"
    protected getProposedPath(context: PathContext) { return PathProposer.getProfilesReportFilename(context) }

    constructor(
        clientFactory: NERMClientFactory,
        options: ExportOptions,
        private readonly profileType: Pick<ProfileType, "id" | "name">) {
        super(clientFactory, options, profileType.name)
    }

    protected async getRows({ client, task, token }: ExportContext): Promise<CsvValue[][]> {
        task.report({ message: "Loading attributes..." })
        const attributes = await paginator(client, client.getAttributes, {})
        const byUid = new Map<string, Attribute>()
        attributes.filter(x => x.archived).forEach(x => byUid.set(x.uid, x))
        attributes.filter(x => !x.archived).forEach(x => byUid.set(x.uid, x))

        task.report({ message: "Loading profiles..." })
        const profiles: Profile[] = await paginator(client, client.getProfiles, {
            profile_type_id: this.profileType.id,
            order: "name"
        })

        const fixed = ["name", "status", "id_proofing_status"]
        const uids = [...new Set(profiles.flatMap(p => Object.keys(p.attributes ?? {})))]
            .filter(x => !fixed.includes(x))
            .sort((a, b) => a.localeCompare(b))

        // lookups for references, loaded only if needed
        const profileNames = new Map<string, Map<string, string>>()
        let userLogins: Map<string, string> | undefined
        const getProfileNames = async (typeId: string | null | undefined) => {
            const key = typeId ?? ""
            if (!profileNames.has(key)) {
                task.report({ message: "Loading referenced profiles..." })
                const referenced = await paginator(client, client.getProfiles, {
                    ...(typeId ? { profile_type_id: typeId } : {}),
                    exclude_attributes: true
                })
                profileNames.set(key, new Map(referenced.map(x => [x.id!, x.name ?? ""])))
            }
            return profileNames.get(key)!
        }
        const getUserLogins = async () => {
            if (!userLogins) {
                task.report({ message: "Loading referenced users..." })
                const users = await paginator(client, client.getUsers, {})
                userLogins = new Map(users.map(u => [u.id, u.login || u.email || u.name]))
            }
            return userLogins
        }

        const rows: CsvValue[][] = [[...fixed, ...uids]]
        for (const profile of profiles) {
            if (token.isCancellationRequested) { break }
            const row: CsvValue[] = [profile.name, profile.status, profile.id_proofing_status]
            for (const uid of uids) {
                const raw = (profile.attributes as Record<string, unknown> | undefined)?.[uid]
                row.push(await this.formatValue(byUid.get(uid), raw, getProfileNames, getUserLogins))
            }
            rows.push(row)
        }
        return rows
    }

    private async formatValue(
        attribute: Attribute | undefined,
        raw: unknown,
        getProfileNames: (typeId: string | null | undefined) => Promise<Map<string, string>>,
        getUserLogins: () => Promise<Map<string, string>>
    ): Promise<string> {
        if (raw === null || raw === undefined || raw === "") { return "" }

        const multi = !!attribute && (MULTI_BY_NATURE.includes(attribute.type)
            || (attribute.allow_multiple_selections
                && (PROFILE_REF.includes(attribute.type) || USER_REF.includes(attribute.type))))
        let values: string[]
        if (Array.isArray(raw)) {
            values = raw.map(String)
        } else if (multi && typeof raw === "string") {
            values = raw.split(CSV_MULTIVALUE_SEPARATOR).map(x => x.trim()).filter(x => x)
        } else {
            values = [String(raw)]
        }

        if (attribute && PROFILE_REF.includes(attribute.type)) {
            const names = await getProfileNames(attribute.profile_type_id)
            values = values.map(v => names.get(v) ?? v)
        } else if (attribute && USER_REF.includes(attribute.type)) {
            const logins = await getUserLogins()
            values = values.map(v => logins.get(v) ?? v)
        }
        return values.join(CSV_MULTIVALUE_SEPARATOR)
    }
}
