import { countBy } from 'es-toolkit';
import type { Bucket } from './activity';
import { dateFormats } from './format';

export const growMs = 400;

export const cornerRadius = (bars: number) => (bars <= 12 ? 4 : bars <= 24 ? 3 : 2);

export function chartPoints(series: readonly Bucket[], days: number, timeZone: string) {
    const { shortDate, clock, zoneName } = dateFormats(timeZone);
    const write = days === 1 ? clock : shortDate;
    const written = countBy(series, ({ at }) => write(at));
    return series.map((bucket) => {
        const label = write(bucket.at);
        return { ...bucket, label: written[label] > 1 ? `${label} ${zoneName(bucket.at)}` : label };
    });
}
