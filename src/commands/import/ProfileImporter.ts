import * as vscode from 'vscode';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { parse } from 'csv-parse/sync';
import { Attribute, AttributeOption, Profile, User } from '../../models/API';
import { NERMClient } from '../../services/NERMClient';
import { paginator } from '../../services/paginator';
import { CSVLogWriter, CSVLogWriterLogType } from '../../utils/CSVLogWriter';
import { isBlank, isNotBlank } from '../../utils/stringUtils';
import { openPreview } from '../../utils/vsCodeHelpers';

/** Separator for multi-valued attributes */
export const CSV_MULTIVALUE_SEPARATOR = ","

/** Columns that are not attributes but fields of the profile itself. Used only if no attribute has this uid */
const PROFILE_FIELDS = ["name", "status", "id_proofing_status"] as const
const ID_PROOFING_STATUSES = ["pending", "pass", "fail"] as const
const PROFILE_STATUSES = ["Active", "Inactive", "On Leave", "Terminated"]
const DEFAULT_STATUS = "Active"

const MULTI_BY_NATURE: Attribute["type"][] = ["CheckBoxesAttribute", "TagsAttribute"]
const PROFILE_REF: Attribute["type"][] = ["ProfileSelectAttribute", "ProfileSearchAttribute"]
const USER_REF: Attribute["type"][] = [
    "ContributorSearchAttribute", "ContributorSelectAttribute",
    "OwnerSearchAttribute", "OwnerSelectAttribute"
]
const OPTION_BASED: Attribute["type"][] = ["DropDownAttribute", "RadioButtonsAttribute", "CheckBoxesAttribute"]

type CsvRow = Record<string, string>

interface ImportResult {
    success: number
    error: number
}

class UserCancelledError extends Error { }

export class ProfileImporter {
    private readonly logFilePath: string
    private readonly logWriter: CSVLogWriter

    private readonly profileCache = new Map<string, Promise<string>>()
    private readonly userCache = new Map<string, Promise<string>>()
    private readonly optionsCache = new Map<string, Promise<AttributeOption[]>>()

    constructor(
        private readonly client: NERMClient,
        private readonly tenantLabel: string,
        private readonly profileTypeId: string,
        private readonly profileTypeName: string,
        private readonly fileUri: vscode.Uri
    ) {
        this.logFilePath = path.join(os.tmpdir(), `import-profiles-${Date.now()}.log`)
        this.logWriter = new CSVLogWriter(this.logFilePath)
    }

    async importFileWithProgression(): Promise<void> {
        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: `Importing profiles "${this.profileTypeName}" to ${this.tenantLabel}...`,
            cancellable: true
        }, (task, token) => this.importFile(task, token))
    }

    private async importFile(task: vscode.Progress<{ message?: string, increment?: number }>, token: vscode.CancellationToken): Promise<void> {
        const result: ImportResult = { success: 0, error: 0 }
        let processedLines = 0
        let failed = false
        try {
            await this.writeLog(null, 'Profile', CSVLogWriterLogType.INFO,
                `Importing file from ${this.fileUri.fsPath} as "${this.profileTypeName}" in ${this.tenantLabel}`)

            const { headers, rows } = this.readCsv()
            if (rows.length === 0) {
                throw new Error("The CSV file does not contain any data")
            }

            const pick = await vscode.window.showQuickPick([
                { label: "Create only", description: "Create new profiles, fail if they already exist", update: false },
                { label: "Create or update (upsert)", description: "Update the existing profile resolved by 'name'. Column 'name' is required", update: true },
            ], { title: "Import mode", placeHolder: "Create only or update existing profiles?" })
            if (!pick) {
                await this.writeLog(null, 'Profile', CSVLogWriterLogType.INFO, "Import cancelled by the user")
                throw new UserCancelledError()
            }
            const updateMode = pick.update
            if (updateMode && !headers.includes("name")) {
                throw new Error("Column 'name' is required to update profiles")
            }
            await this.writeLog(null, 'Profile', CSVLogWriterLogType.INFO, `Mode: ${updateMode ? "update" : "create only"}`)

            task.report({ message: "Loading attributes..." })
            const attributes = await paginator(this.client, this.client.getAttributes, {})
            const attributesByUid = new Map<string, Attribute>()
            // non archived attributes win in case of duplicated uid
            attributes.filter(x => x.archived).forEach(x => attributesByUid.set(x.uid, x))
            attributes.filter(x => !x.archived).forEach(x => attributesByUid.set(x.uid, x))

            const columns = headers.filter(x => isNotBlank(x))
            const unresolved = columns.filter(c =>
                !attributesByUid.has(c) && !(PROFILE_FIELDS as readonly string[]).includes(c))
            if (unresolved.length > 0) {
                await this.writeLog(null, 'Profile', CSVLogWriterLogType.WARNING,
                    `Ignored columns, no attribute with such uid: ${unresolved.join(", ")}`)
                const answer = await vscode.window.showWarningMessage(
                    `${unresolved.length} column(s) cannot be resolved to an attribute uid and will be ignored:\n${unresolved.map(x => `- ${x}`).join("\n")}`,
                    { modal: true },
                    "Ignore and continue")
                if (answer !== "Ignore and continue") {
                    await this.writeLog(null, 'Profile', CSVLogWriterLogType.INFO, "Import cancelled by the user")
                    throw new UserCancelledError()
                }
            }
            const resolvedColumns = columns.filter(x => !unresolved.includes(x))
            if (resolvedColumns.length === 0) {
                throw new Error("No column can be resolved to an attribute")
            }

            const incr = 100 / rows.length
            for (const { row, line } of rows) {
                if (token.isCancellationRequested) {
                    throw new UserCancelledError()
                }
                processedLines++
                const label = this.getLabel(row, resolvedColumns)
                task.report({ increment: incr, message: label })

                const errors: string[] = []
                const profileAttributes: Record<string, string | string[]> = {}
                const profileFields: Partial<Record<typeof PROFILE_FIELDS[number], string>> = {}

                for (const column of resolvedColumns) {
                    const raw = row[column]
                    if (isBlank(raw)) { continue }
                    const attribute = attributesByUid.get(column)
                    if (!attribute) {
                        profileFields[column as typeof PROFILE_FIELDS[number]] = raw.trim()
                        continue
                    }
                    try {
                        profileAttributes[column] = await this.convertValue(attribute, raw)
                    } catch (error: any) {
                        errors.push(`Column '${column}': ${error.message ?? error}`)
                    }
                }

                if (token.isCancellationRequested) {
                    throw new UserCancelledError()
                }

                if (updateMode && isBlank(profileFields.name)) {
                    errors.push("Column 'name' is required to update a profile")
                }

                if (isBlank(profileFields.status)) {
                    if (updateMode) {
                        delete profileFields.status
                    } else {
                        profileFields.status = DEFAULT_STATUS
                    }
                } else {
                    const status = PROFILE_STATUSES.find(s => s.toLowerCase() === profileFields.status!.trim().toLowerCase())
                    if (status) {
                        profileFields.status = status
                    } else {
                        errors.push(`Column 'status': invalid value '${profileFields.status}'. Allowed values: ${PROFILE_STATUSES.map(s => `'${s}'`).join(", ")}`)
                    }
                }

                if (isNotBlank(profileFields.id_proofing_status)) {
                    const idProofing = ID_PROOFING_STATUSES.find(s => s === profileFields.id_proofing_status!.trim().toLowerCase())
                    if (idProofing) {
                        profileFields.id_proofing_status = idProofing
                    } else {
                        errors.push(`Column 'id_proofing_status': invalid value '${profileFields.id_proofing_status}'. Allowed values: ${ID_PROOFING_STATUSES.map(s => `'${s}'`).join(", ")}`)
                    }
                }

                if (errors.length > 0) {
                    result.error++
                    for (const e of errors) {
                        await this.writeLog(line, label, CSVLogWriterLogType.ERROR, e)
                    }
                    await this.writeLog(line, label, CSVLogWriterLogType.ERROR, "Line skipped")
                    continue
                }

                if (updateMode) {
                    try {
                        const id = await this.findExistingProfileId(profileFields.name!)
                        await this.client.updateProfile({
                            profile: {
                                ...profileFields,
                                id,
                                attributes: profileAttributes
                            } as Profile
                        })
                        result.success++
                        await this.writeLog(line, label, CSVLogWriterLogType.SUCCESS, `Successfully updated profile '${label}'`)
                    } catch (error: any) {
                        result.error++
                        await this.writeLog(line, label, CSVLogWriterLogType.ERROR, `Cannot update profile: ${this.getErrorMessage(error)}`)
                    }
                    continue
                }

                try {
                    const created = await this.client.createProfile({
                        profile: {
                            ...profileFields,
                            profile_type_id: this.profileTypeId,
                            attributes: profileAttributes
                        }
                    })
                    result.success++
                    await this.writeLog(line, created?.name ?? label, CSVLogWriterLogType.SUCCESS, `Successfully imported profile '${created?.name ?? label}'`)
                } catch (error: any) {
                    result.error++
                    await this.writeLog(line, label, CSVLogWriterLogType.ERROR, `Cannot create profile: ${this.getErrorMessage(error)}`)
                }
            }
        } catch (error) {
            if (error instanceof UserCancelledError) {
                await this.writeLog(null, 'Profile', CSVLogWriterLogType.INFO, "Import interrupted")
            } else {
                failed = true
                const message = error instanceof Error ? error.message : String(error)
                await this.writeLog(null, 'Profile', CSVLogWriterLogType.ERROR, message)
                vscode.window.showErrorMessage(message)
            }
        }

        if (!failed) {
            const message = `${processedLines} line(s) processed. ${result.success} successfully imported. ${result.error} error(s).`
            await this.writeLog(null, 'Profile', CSVLogWriterLogType.INFO, message)
            if (processedLines > 0 && result.error === processedLines) {
                vscode.window.showErrorMessage(message)
            } else if (result.error > 0) {
                vscode.window.showWarningMessage(message)
            } else {
                vscode.window.showInformationMessage(message)
            }
        }

        await this.logWriter.end()
        await openPreview(this.logFilePath, "log")
    }

    ////////////////////////////////
    // CSV
    ////////////////////////////////

    private readCsv(): { headers: string[], rows: { row: CsvRow, line: number }[] } {
        if (!fs.existsSync(this.fileUri.fsPath)) {
            throw new Error(`File ${this.fileUri.fsPath} does not exist`)
        }
        const content = fs.readFileSync(this.fileUri.fsPath, { encoding: "utf8" })
        const firstLine = content.replace(/^\uFEFF/, "").split(/\r?\n/, 1)[0] ?? ""
        const delimiter = detectDelimiter(firstLine)

        const records: { record: CsvRow, info: { lines: number } }[] = parse(content, {
            columns: true,
            skip_empty_lines: true,
            bom: true,
            trim: true,
            delimiter,
            info: true,
            relax_column_count: true,
        })
        const headers = [...new Set(records.flatMap(x => Object.keys(x.record)))]
        // when there is no record, headers cannot be read from records
        return {
            headers,
            rows: records.map(x => ({ row: x.record, line: x.info.lines }))
        }
    }

    private getLabel(row: CsvRow, columns: string[]): string {
        if (isNotBlank(row["name"])) { return row["name"].trim() }
        const first = columns.find(c => isNotBlank(row[c]))
        return first ? row[first].trim() : "(empty)"
    }

    private getErrorMessage(error: any): string {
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

    ////////////////////////////////
    // Values
    ////////////////////////////////

    private isMultiValued(attribute: Attribute): boolean {
        if (MULTI_BY_NATURE.includes(attribute.type)) { return true }
        return attribute.allow_multiple_selections
            && (PROFILE_REF.includes(attribute.type) || USER_REF.includes(attribute.type))
    }

    /**
     * Converts the content of a cell into a value that can be sent to the API.
     * @throws Error if the value is not valid for this attribute
     */
    private async convertValue(attribute: Attribute, raw: string): Promise<string | string[]> {
        if (attribute.type === "AttachmentAttribute") {
            throw new Error("Attachment attributes are not supported")
        }

        const multi = this.isMultiValued(attribute)
        const values = multi
            ? raw.split(CSV_MULTIVALUE_SEPARATOR).map(x => x.trim()).filter(x => x.length > 0)
            : [raw.trim()]

        const converted: string[] = []
        for (const value of values) {
            converted.push(await this.convertSingleValue(attribute, value))
        }
        return multi ? converted : converted[0]
    }

    private async convertSingleValue(attribute: Attribute, value: string): Promise<string> {
        if (OPTION_BASED.includes(attribute.type)) {
            return await this.resolveOption(attribute, value)
        }
        if (PROFILE_REF.includes(attribute.type)) {
            return await this.resolveProfile(attribute, value)
        }
        if (USER_REF.includes(attribute.type)) {
            return await this.resolveUser(value)
        }
        if (attribute.type === "DateAttribute") {
            this.checkDate(attribute, value)
        }
        return value
    }

    private async resolveOption(attribute: Attribute, value: string): Promise<string> {
        let promise = this.optionsCache.get(attribute.id)
        if (!promise) {
            promise = paginator(this.client, this.client.getAttributeOptions, { ne_attribute_id: attribute.id })
            this.optionsCache.set(attribute.id, promise)
        }
        const options = await promise
        const exact = options.find(x => x.option === value)
        if (exact) { return exact.option }
        const matches = options.filter(x => x.option.toLowerCase() === value.toLowerCase())
        if (matches.length === 1) { return matches[0].option }
        const allowed = options.map(x => `'${x.option}'`).join(", ")
        throw new Error(`Invalid value '${value}'. Allowed values: ${allowed || "(none)"}`)
    }

    private async resolveProfile(attribute: Attribute, name: string): Promise<string> {
        const typeId = attribute.profile_type_id ?? undefined
        const key = `${typeId}|${name.toLowerCase()}`
        let promise = this.profileCache.get(key)
        if (!promise) {
            promise = this.searchProfile(name, typeId)
            this.profileCache.set(key, promise)
        }
        try {
            return await promise
        } catch (error) {
            // do not cache failures
            this.profileCache.delete(key)
            throw error
        }
    }

    private async searchProfile(name: string, profileTypeId: string | undefined): Promise<string> {
        const response = await this.client.getProfiles({
            name,
            profile_type_id: profileTypeId,
            exclude_attributes: true,
            limit: 100
        })
        const candidates: Profile[] = response.data.filter(x => x.name?.toLowerCase() === name.toLowerCase())
        const exact = candidates.filter(x => x.name === name)
        const matches = exact.length > 0 ? exact : candidates
        if (matches.length === 0) {
            throw new Error(`No profile found with name '${name}'`)
        }
        if (matches.length > 1) {
            throw new Error(`${matches.length} profiles found with name '${name}'`)
        }
        return matches[0].id!
    }

    /**
     * Finds the single profile of the imported type with this name.
     * @throws Error if no profile or several profiles match
     */
    private async findExistingProfileId(name: string): Promise<string> {
        const response = await this.client.getProfiles({
            name,
            profile_type_id: this.profileTypeId,
            exclude_attributes: true,
            limit: 100
        })
        const candidates = (response.data ?? []).filter(x => x.name?.toLowerCase() === name.toLowerCase())
        const exact = candidates.filter(x => x.name === name)
        const matches = exact.length > 0 ? exact : candidates
        if (matches.length === 0) {
            throw new Error(`No profile found with name '${name}'`)
        }
        if (matches.length > 1) {
            throw new Error(`${matches.length} profiles found with name '${name}'`)
        }
        return matches[0].id!
    }

    private async resolveUser(value: string): Promise<string> {
        const key = value.toLowerCase()
        let promise = this.userCache.get(key)
        if (!promise) {
            promise = this.searchUser(value)
            this.userCache.set(key, promise)
        }
        try {
            return await promise
        } catch (error) {
            this.userCache.delete(key)
            throw error
        }
    }

    /**
     * Searches a user by name, login then email
     */
    private async searchUser(value: string): Promise<string> {
        const lower = value.toLowerCase()
        const found = new Map<string, User>()
        for (const field of ["name", "login", "email"] as const) {
            let users: User[] = []
            try {
                users = (await this.client.getUsers({ [field]: value, limit: 100 })).data ?? []
            } catch (error: any) {
                // NERM answers with an error when no user is found
                const status = error?.response?.status
                if (status !== 400 && status !== 404) { throw error }
            }
            users.filter(u => u[field]?.toLowerCase() === lower).forEach(u => found.set(u.id, u))
            if (found.size > 0) { break } // first field matching wins
        }
        if (found.size === 0) {
            throw new Error(`No user found with name, login or email '${value}'`)
        }
        if (found.size > 1) {
            throw new Error(`${found.size} users found for '${value}'`)
        }
        return [...found.keys()][0]
    }

    private checkDate(attribute: Attribute, value: string) {
        const format = attribute.date_format
        if (!format) { return }
        const separator = format.includes("/") ? "/" : "-"
        const order = format.split(separator)
        const parts = value.split(separator)
        const valid = parts.length === 3 && parts.every(p => /^\d+$/.test(p))
        if (valid) {
            const get = (part: string) => parseInt(parts[order.indexOf(part)], 10)
            const year = get("yyyy"), month = get("mm"), day = get("dd")
            const date = new Date(Date.UTC(year, month - 1, day))
            if (parts[order.indexOf("yyyy")].length === 4
                && date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day) {
                return
            }
        }
        throw new Error(`Invalid date '${value}'. Expected format: ${format}`)
    }

    ////////////////////////////////
    // Log
    ////////////////////////////////

    private async writeLog(csvLine: number | null, objectName: string, type: CSVLogWriterLogType, message: string) {
        const lnStr = String(csvLine ?? 0)
        await this.logWriter.writeLine(type, `[CSV${lnStr.padStart(8, '0')}][${objectName}] ${message}`)
    }
}

/**
 * Semicolon wins only if the header has more unquoted semicolons than commas
 */
export function detectDelimiter(headerLine: string): "," | ";" {
    let commas = 0, semicolons = 0, inQuotes = false
    for (const char of headerLine) {
        if (char === '"') { inQuotes = !inQuotes; continue }
        if (inQuotes) { continue }
        if (char === ",") { commas++ } else if (char === ";") { semicolons++ }
    }
    return semicolons > commas ? ";" : ","
}
