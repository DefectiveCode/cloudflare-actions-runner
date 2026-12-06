import { TZDate } from '@date-fns/tz';
import { format, isMonday, set, startOfDay, subDays } from 'date-fns';
import { sendHour } from './email';

export type ReportWindow = Readonly<{ previous: number; from: number; to: number }>;

export type DuePeriod = ReportWindow & Readonly<{ type: 'weekly' | 'daily'; period: string }>;

export function duePeriods(now: number, timeZone: string, enabledAt: number): DuePeriod[] {
    const local = new TZDate(now, timeZone);
    const today = startOfDay(local);
    const slot = set(today, { hours: sendHour }).getTime();
    if (now < slot || slot < enabledAt) return [];
    const daysAgo = (days: number) => startOfDay(subDays(today, days)).getTime();
    const period = (type: DuePeriod['type'], days: number): DuePeriod => ({
        type,
        period: format(today, 'yyyy-MM-dd'),
        previous: daysAgo(days * 2),
        from: daysAgo(days),
        to: today.getTime(),
    });
    return [period('daily', 1), ...(isMonday(local) ? [period('weekly', 7)] : [])];
}
