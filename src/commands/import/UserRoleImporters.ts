import * as vscode from 'vscode';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { parse } from 'csv-parse/sync';
import { Role, RoleType, User, UserType, UserTypeValue } from '../../models/API';
import { NERMClient } from '../../services/NERMClient';
import { paginator } from '../../services/paginator';
import { CSVLogWriter, CSVLogWriterLogType } from '../../utils/CSVLogWriter';
import { isBlank, isNotBlank } from '../../utils/stringUtils';
import { openPreview } from '../../utils/vsCodeHelpers';
import { CSV_MULTIVALUE_SEPARATOR, detectDelimiter } from './ProfileImporter';

type CsvRow = Record<string, string>

const USER_STATUSES = ["Active", "Disabled"]
const USER_TYPES = Object.values(UserType) as string[]
const ROLE_TYPES: RoleType[] = ["NeaccessRole", "NeprofileRole"]

class UserCancelledError extends Error { }

/**
 * Common logic: read the CSV, loop over the lines, log and report.
 */
abstract class BaseImporter {
    protected abstract readonly objectType: "User" | "Role"
    protected abstract readonly requiredColumns: string[]
    protected abstract readonly knownColumns: string[]
    /** Asks the mode if the importer supports several */
    protected updateMode = false

    private readonly logFilePath: string
    private readonly logWriter: CSVLogWriter

    constructor(
        protected readonly client: NERMClient,
        protected readonly tenantLabel: string,
        protected readonly fileUri: vscode.Uri
    ) {
        this.logFilePath = path.join(os.tmpdir(), `import-${Date.now()}.log`)
        this.logWriter = new CSVLogWriter(this.logFilePath)
    }

    /** Creates or updates one object. Throws an Error with a readable message. Returns the label for the log. */
    protected abstract processRow(row: CsvRow): Promise<string>
    /** Hook called before the loop, to ask for the mode for instance. Returns false to cancel. */
    protected async prepare(_headers: string[]): Promise<boolean> { return true }

    async importFileWithProgression(): Promise<void> {
        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: `Importing ${this.objectType.toLowerCase()}s to ${this.tenantLabel}...`,
            cancellable: true
        }, (task, token) => this.importFile(task, token))
    }

    private async importFile(task: vscode.Progress<{ message?: string, increment?: number }>, token: vscode.CancellationToken): Promise<void> {
        let success = 0, error = 0, processed = 0
        let failed = false
        try {
            await this.log(null, CSVLogWriterLogType.INFO,
                `Importing ${this.objectType.toLowerCase()}s from ${this.fileUri.fsPath} in ${this.tenantLabel}`)
            const { headers, rows } = this.readCsv()
            if (rows.length === 0) {
                throw new Error("The CSV file does not contain any data")
            }
            const missing = this.requiredColumns.filter(c => !headers.includes(c))
            if (missing.length > 0) {
                throw new Error(`Missing required column(s): ${missing.join(", ")}`)
            }
            const unknown = headers.filter(h => isNotBlank(h) && !this.knownColumns.includes(h))
            if (unknown.length > 0) {
                await this.log(null, CSVLogWriterLogType.WARNING, `Ignored columns: ${unknown.join(", ")}`)
            }
            if (!await this.prepare(headers)) {
                await this.log(null, CSVLogWriterLogType.INFO, "Import cancelled by the user")
                throw new UserCancelledError()
            }

            const incr = 100 / rows.length
            for (const { row, line } of rows) {
                if (token.isCancellationRequested) { throw new UserCancelledError() }
                processed++
                const label = row["name"]?.trim() || row["login"]?.trim() || "(empty)"
                task.report({ increment: incr, message: label })
                try {
                    const done = await this.processRow(row)
                    success++
                    await this.log(line, CSVLogWriterLogType.SUCCESS, done, label)
                } catch (e: any) {
                    error++
                    await this.log(line, CSVLogWriterLogType.ERROR, `${this.getErrorMessage(e)}. Line skipped`, label)
                }
            }
        } catch (e) {
            if (e instanceof UserCancelledError) {
                await this.log(null, CSVLogWriterLogType.INFO, "Import interrupted")
            } else {
                failed = true
                const message = e instanceof Error ? e.message : String(e)
                await this.log(null, CSVLogWriterLogType.ERROR, message)
                vscode.window.showErrorMessage(message)
            }
        }

        if (!failed) {
            const message = `${processed} line(s) processed. ${success} successfully imported. ${error} error(s).`
            await this.log(null, CSVLogWriterLogType.INFO, message)
            if (processed > 0 && error === processed) {
                vscode.window.showErrorMessage(message)
            } else if (error > 0) {
                vscode.window.showWarningMessage(message)
            } else {
                vscode.window.showInformationMessage(message)
            }
        }
        await this.logWriter.end()
        await openPreview(this.logFilePath, "log")
    }

    private readCsv(): { headers: string[], rows: { row: CsvRow, line: number }[] } {
        if (!fs.existsSync(this.fileUri.fsPath)) {
            throw new Error(`File ${this.fileUri.fsPath} does not exist`)
        }
        const content = fs.readFileSync(this.fileUri.fsPath, { encoding: "utf8" })
        const firstLine = content.replace(/^\uFEFF/, "").split(/\r?\n/, 1)[0] ?? ""
        const records: { record: CsvRow, info: { lines: number } }[] = parse(content, {
            columns: true,
            skip_empty_lines: true,
            bom: true,
            trim: true,
            delimiter: detectDelimiter(firstLine),
            info: true,
            relax_column_count: true,
        })
        return {
            headers: [...new Set(records.flatMap(x => Object.keys(x.record)))],
            rows: records.map(x => ({ row: x.record, line: x.info.lines }))
        }
    }

    protected splitMulti(raw: string | undefined): string[] {
        return (raw ?? "").split(CSV_MULTIVALUE_SEPARATOR).map(x => x.trim()).filter(x => x.length > 0)
    }

    /** Case insensitive match against a list of allowed values */
    protected matchAllowed(column: string, raw: string, allowed: string[]): string {
        const found = allowed.find(x => x.toLowerCase() === raw.trim().toLowerCase())
        if (!found) {
            throw new Error(`Column '${column}': invalid value '${raw}'. Allowed values: ${allowed.map(x => `'${x}'`).join(", ")}`)
        }
        return found
    }

    protected getErrorMessage(error: any): string {
        const data = error?.response?.data
        if (data && typeof data === "object") {
            const details = data.errors && typeof data.errors === "object"
                ? Object.entries(data.errors)
                    .map(([field, errs]) => `${field}: ${Array.isArray(errs) ? errs.join(", ") : errs}`)
                    .join("; ")
                : ""
            const base = data.error ?? error.message
            return details ? `${base} (${details})` : base
        }
        if (typeof data === "string" && data) { return data }
        return error?.message ?? String(error)
    }

    protected async log(csvLine: number | null, type: CSVLogWriterLogType, message: string, objectName?: string) {
        const lnStr = String(csvLine ?? 0)
        await this.logWriter.writeLine(type, `[CSV${lnStr.padStart(8, '0')}][${objectName ?? this.objectType}] ${message}`)
    }
}

/**
 * Columns: name, login, email, type, title, status, locale, preferred_language, group_strings.
 * Required for creation: name, login, email, type. Upsert is resolved by login.
 */
export class UserImporter extends BaseImporter {
    protected readonly objectType = "User"
    protected readonly requiredColumns = ["login"]
    protected readonly knownColumns = ["name", "login", "email", "type", "title", "status", "locale", "preferred_language", "group_strings"]

    protected async prepare(headers: string[]): Promise<boolean> {
        const pick = await vscode.window.showQuickPick([
            { label: "Create only", description: "Create new users, fail if they already exist", update: false },
            { label: "Create or update (upsert)", description: "Update the existing user resolved by 'login', create it otherwise", update: true },
        ], { title: "Import mode", placeHolder: "Create only or update existing users?" })
        if (!pick) { return false }
        this.updateMode = pick.update
        await this.log(null, CSVLogWriterLogType.INFO, `Mode: ${this.updateMode ? "upsert" : "create only"}`)
        if (!this.updateMode) {
            const missing = ["name", "email", "type"].filter(c => !headers.includes(c))
            if (missing.length > 0) {
                throw new Error(`Missing required column(s) to create users: ${missing.join(", ")}`)
            }
        }
        return true
    }

    protected async processRow(row: CsvRow): Promise<string> {
        const login = row["login"]
        if (isBlank(login)) { throw new Error("Column 'login' is required") }

        const fields: Record<string, string> = {}
        for (const column of this.knownColumns) {
            if (column !== "login" && isNotBlank(row[column])) { fields[column] = row[column].trim() }
        }
        if (fields.status) { fields.status = this.matchAllowed("status", fields.status, USER_STATUSES) }
        if (fields.type) { fields.type = this.matchAllowed("type", fields.type, USER_TYPES) }

        const existing = this.updateMode ? await this.findByLogin(login.trim()) : undefined
        if (existing) {
            await this.client.updateUser({ user: { ...fields, id: existing.id } as unknown as User })
            return `Successfully updated user '${login}'`
        }

        for (const c of ["name", "email", "type"]) {
            if (isBlank(fields[c])) { throw new Error(`Column '${c}' is required to create a user`) }
        }
        await this.client.createUser({
            user: {
                ...fields,
                login: login.trim(),
                name: fields.name,
                email: fields.email,
                type: fields.type as UserTypeValue
            }
        })
        return `Successfully created user '${login}'`
    }

    private async findByLogin(login: string): Promise<User | undefined> {
        let users: User[] = []
        try {
            users = (await this.client.getUsers({ login, limit: 100 })).data ?? []
        } catch (error: any) {
            // NERM answers with an error when no user is found
            const status = error?.response?.status
            if (status !== 400 && status !== 404) { throw error }
        }
        const matches = users.filter(u => u.login?.toLowerCase() === login.toLowerCase())
        if (matches.length > 1) { throw new Error(`${matches.length} users found with login '${login}'`) }
        return matches[0]
    }
}

/**
 * Columns: name, uid, type, groups. Required to create: name, uid, type. Upsert is resolved by uid.
 */
export class RoleImporter extends BaseImporter {
    protected readonly objectType = "Role"
    protected readonly requiredColumns = ["uid"]
    protected readonly knownColumns = ["name", "uid", "type", "groups"]
    private rolesPromise?: Promise<Role[]>

    protected async prepare(headers: string[]): Promise<boolean> {
        const pick = await vscode.window.showQuickPick([
            { label: "Create only", description: "Create new roles, fail if they already exist", update: false },
            { label: "Create or update (upsert)", description: "Update the existing role resolved by 'uid', create it otherwise", update: true },
        ], { title: "Import mode", placeHolder: "Create only or update existing roles?" })
        if (!pick) { return false }
        this.updateMode = pick.update
        await this.log(null, CSVLogWriterLogType.INFO, `Mode: ${this.updateMode ? "upsert" : "create only"}`)
        if (!this.updateMode) {
            const missing = ["name", "type"].filter(c => !headers.includes(c))
            if (missing.length > 0) {
                throw new Error(`Missing required column(s) to create roles: ${missing.join(", ")}`)
            }
        }
        return true
    }

    protected async processRow(row: CsvRow): Promise<string> {
        if (isBlank(row["uid"])) { throw new Error("Column 'uid' is required") }
        const uid = row["uid"].trim()

        const existing = this.updateMode ? await this.findByUid(uid) : undefined
        if (existing) {
            const fields: { name?: string, type?: RoleType, groups?: string[] } = {}
            if (isNotBlank(row["name"])) { fields.name = row["name"].trim() }
            if (isNotBlank(row["type"])) { fields.type = this.matchAllowed("type", row["type"], ROLE_TYPES) as RoleType }
            if (isNotBlank(row["groups"])) { fields.groups = this.splitMulti(row["groups"]) }
            await this.client.updateRole({ role: { ...fields, id: existing.id } })
            return `Successfully updated role '${uid}'`
        }

        for (const c of ["name", "type"]) {
            if (isBlank(row[c])) { throw new Error(`Column '${c}' is required to create a role`) }
        }
        const type = this.matchAllowed("type", row["type"], ROLE_TYPES) as RoleType
        const groups = this.splitMulti(row["groups"])
        const created: Role = await this.client.createRole({
            role: { name: row["name"].trim(), uid: row["uid"].trim(), type, groups }
        })
        return `Successfully created role '${created?.name ?? row["name"]}'`
    }

    private async findByUid(uid: string): Promise<Role | undefined> {
        this.rolesPromise ??= paginator(this.client, this.client.getRoles, {})
        return (await this.rolesPromise).find(r => r.uid === uid)
    }
}
