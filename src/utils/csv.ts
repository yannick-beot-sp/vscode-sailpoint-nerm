export type CsvValue = string | number | boolean | null | undefined

export function escapeCsvValue(value: CsvValue, delimiter = ","): string {
    if (value === null || value === undefined) { return "" }
    const str = String(value)
    if (str.includes(delimiter) || /["\r\n]/.test(str) || /^\s|\s$/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`
    }
    return str
}

export function toCsvLine(values: CsvValue[], delimiter = ","): string {
    return values.map(x => escapeCsvValue(x, delimiter)).join(delimiter)
}
