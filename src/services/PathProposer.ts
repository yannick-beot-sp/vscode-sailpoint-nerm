import * as os from 'os';
import * as vscode from 'vscode';

export const CONFIG_SECTION = "vscode-sailpoint-nerm"
export const USERS_REPORT_FILENAME_CONF = "report.users.filename"
export const ROLES_REPORT_FILENAME_CONF = "report.roles.filename"
export const PROFILES_REPORT_FILENAME_CONF = "report.profiles.filename"

const DEFAULT_FILENAMES: Record<string, string> = {
    [USERS_REPORT_FILENAME_CONF]: "%x/reports/%T-Users-%y%M%d-%h%m%s.csv",
    [ROLES_REPORT_FILENAME_CONF]: "%x/reports/%T-Roles-%y%M%d-%h%m%s.csv",
    [PROFILES_REPORT_FILENAME_CONF]: "%x/reports/%T-Profiles-%S-%y%M%d-%h%m%s.csv",
}

/** Characters that are not allowed in a file name are replaced */
function sanitize(value: string): string {
    return value.replace(/[\/\\?%*:|"<>\x00-\x1f]/g, "_").trim()
}

export interface PathContext {
    /** Tenant label */
    tenantLabel: string
    /** Host of the tenant URL */
    tenantHost?: string
    /** Profile type name */
    objectName?: string
}

/**
 * Proposes paths for exports. Patterns are configurable and rely on variable substitution:
 * - %u: user home dir
 * - %w: first workspace folder
 * - %x: workspace folder if defined, else home dir
 * - %y, %M, %d, %h, %m, %s: year, month, day, hours, minutes, seconds (UTC)
 * - %t: tenant host
 * - %T: tenant label
 * - %S: object name (e.g. profile type)
 */
export class PathProposer {

    public static replaceVariables(path: string, context: PathContext): string {
        const w = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
        const now = new Date()
        const values: Record<string, string> = {
            u: os.homedir(),
            w: w ?? "",
            x: w ?? os.homedir(),
            y: String(now.getUTCFullYear()),
            M: String(now.getUTCMonth() + 1).padStart(2, '0'),
            d: String(now.getUTCDate()).padStart(2, '0'),
            h: String(now.getUTCHours()).padStart(2, '0'),
            m: String(now.getUTCMinutes()).padStart(2, '0'),
            s: String(now.getUTCSeconds()).padStart(2, '0'),
            t: sanitize(context.tenantHost ?? context.tenantLabel),
            T: sanitize(context.tenantLabel),
            S: sanitize(context.objectName ?? ""),
        }
        // single pass so that substituted values are not re-evaluated
        return path.replace(/%([a-zA-Z])/g, (match, key: string) => key in values ? values[key] : match)
    }

    private static get(key: string, context: PathContext): string {
        let pattern = vscode.workspace.getConfiguration(CONFIG_SECTION).get<string>(key)
        if (!pattern || pattern.trim() === "") {
            pattern = DEFAULT_FILENAMES[key]
        }
        return this.replaceVariables(pattern, context)
    }

    public static getUsersReportFilename(context: PathContext): string {
        return this.get(USERS_REPORT_FILENAME_CONF, context)
    }

    public static getRolesReportFilename(context: PathContext): string {
        return this.get(ROLES_REPORT_FILENAME_CONF, context)
    }

    public static getProfilesReportFilename(context: PathContext): string {
        return this.get(PROFILES_REPORT_FILENAME_CONF, context)
    }
}
