export type LogLine = Readonly<{ time: string; text: string; level: 'command' | 'error' | 'warning' | null }>;

export type LogGroup = Readonly<{ time: string; title: string; lines: LogLine[] }>;

export type LogEntry = LogLine | LogGroup;

export function parseLog(log: string): LogEntry[] {
    const entries: LogEntry[] = [];
    let group: LogGroup | undefined;
    for (const raw of log
        .replace(/^\uFEFF/, '')
        .trimEnd()
        .split(/\r?\n/)) {
        const [, time = '', rest = raw] = raw.match(/^\d{4}-\d\d-\d\dT(\d\d:\d\d:\d\d)(?:\.\d+)?Z ?(.*)$/) ?? [];
        const [, marker, text = rest] = rest.match(/^##\[(group|endgroup|command|error|warning)\](.*)$/) ?? [];
        if (marker === 'group') {
            group = { time, title: text, lines: [] };
            entries.push(group);
        } else if (marker === 'endgroup') {
            group = undefined;
        } else {
            (group?.lines ?? entries).push({ time, text, level: (marker as LogLine['level']) ?? null });
        }
    }
    return entries;
}

export function failingGroup(entries: readonly LogEntry[]): LogGroup | undefined {
    const failed = (line: LogLine) => line.level === 'error';
    const at = entries.findIndex((entry) => ('lines' in entry ? entry.lines.some(failed) : failed(entry)));
    return at < 0 ? undefined : entries.slice(0, at + 1).findLast((entry): entry is LogGroup => 'lines' in entry);
}
