import { tzOffset } from '@date-fns/tz';
import { memoize } from 'es-toolkit';
import { z } from 'zod';
import { useMember } from './member';

export const isTimeZone = (timeZone: string) => !Number.isNaN(tzOffset(timeZone, new Date()));

export const timezoneSchema = z.object({ timezone: z.string().refine(isTimeZone, 'Unknown time zone.'), detected: z.boolean() });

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

export const useDates = () => dateFormats(useMember()?.timezone ?? 'UTC');
