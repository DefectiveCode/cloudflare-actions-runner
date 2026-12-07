import { memoize } from 'es-toolkit';

const grouped = new Intl.NumberFormat('en-US');
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const relative = new Intl.RelativeTimeFormat('en-US', { numeric: 'always' });

export const formatCount = (value: number) => grouped.format(value);

export const quantity = (count: number, noun: string, plural = `${noun}s`) => `${formatCount(count)} ${count === 1 ? noun : plural}`;

export const money = (value: number) => (value > 0 && value < 0.01 ? '<$0.01' : dollars.format(value));

export const percent = (value: number | null) => (value === null ? '—' : `${Math.round(value * 100)}%`);

export const signed = (value: number, show: (value: number) => string) =>
    value === 0 ? 'No change' : `${value > 0 ? '+' : '−'}${show(Math.abs(value))}`;

export const duration = (seconds: number) => {
    if (seconds < 60) return `${seconds}s`;
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
    if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
    return `${formatCount(Math.floor(seconds / 86_400))}d ${Math.floor((seconds % 86_400) / 3600)}h`;
};

const sizeUnits = ['byte', 'kilobyte', 'megabyte', 'gigabyte'];

export const fileSize = (bytes: number) => {
    const power = Math.min(sizeUnits.length - 1, Math.floor(Math.log10(Math.max(bytes, 1)) / 3));
    return new Intl.NumberFormat('en', { style: 'unit', unit: sizeUnits[power], maximumFractionDigits: 1 }).format(bytes / 1000 ** power);
};

export const dateFormats = memoize((timeZone: string) => {
    const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone,
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
        timeZoneName: 'short',
    });
    const parts = (value: string) => Object.fromEntries(formatter.formatToParts(new Date(value)).map((part) => [part.type, part.value]));
    return {
        timeZone,
        shortDate: (value: string) => {
            const { day, month } = parts(value);
            return `${day} ${month}`;
        },
        date: (value: string) => {
            const { day, month, year } = parts(value);
            return `${day} ${month} ${year}`;
        },
        clock: (value: string) => {
            const { hour, minute } = parts(value);
            return `${hour}:${minute}`;
        },
        time: (value: string) => {
            const { hour, minute, second } = parts(value);
            return `${hour}:${minute}:${second}`;
        },
        zoneName: (value: string) => parts(value).timeZoneName,
        dateTime: (value: string) => {
            const { day, month, year, hour, minute, second, timeZoneName } = parts(value);
            return `${day} ${month} ${year} ${hour}:${minute}:${second} ${timeZoneName}`;
        },
    };
});

export type Dates = ReturnType<typeof dateFormats>;

const relativeUnits = [
    ['day', 86_400],
    ['hour', 3600],
    ['minute', 60],
] as const;

export const relativeUntilDate = 30 * 86_400;

export function relativeTime(value: string, now: string, timeZone: string) {
    const seconds = Math.floor((Date.parse(now) - Date.parse(value)) / 1000);
    if (seconds < 60) return 'just now';
    if (seconds >= relativeUntilDate) return dateFormats(timeZone).date(value);
    const [unit, size] = relativeUnits.find(([, size]) => seconds >= size)!;
    return relative.format(-Math.floor(seconds / size), unit);
}
