import { createWriteStream, WriteStream } from 'fs';
import { EOL } from 'os';

export enum CSVLogWriterLogType {
    ERROR = 'ERROR',
    INFO = 'INFO',
    WARNING = 'WARNING',
    SUCCESS = 'SUCCESS'
}

export class CSVLogWriter {
    private output?: WriteStream;

    constructor(private readonly logFilename: string) { }

    private getOutput(): WriteStream {
        if (!this.output) {
            this.output = createWriteStream(this.logFilename, { encoding: 'utf8', autoClose: true });
        }
        return this.output;
    }

    public async writeLine(type: CSVLogWriterLogType, message: string): Promise<void> {
        const timestamp = new Date().toISOString().replace(/\..+/, '');
        const output = this.getOutput();
        output.write(`[${timestamp}][${type.padEnd(CSVLogWriterLogType.SUCCESS.length, ' ')}]${message}${EOL}`);
    }

    /** Resolves once everything is flushed to the file */
    public async end(): Promise<void> {
        const output = this.getOutput();
        await new Promise<void>(resolve => output.end(resolve));
    }
}
