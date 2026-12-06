import { tzOffset } from '@date-fns/tz';
import { z } from 'zod';
import { dateFormats } from './format';
import { useMember } from './member';

export const isTimeZone = (timeZone: string) => !Number.isNaN(tzOffset(timeZone, new Date()));

export const timezoneSchema = z.object({ timezone: z.string().refine(isTimeZone, 'Unknown time zone.'), detected: z.boolean() });

export const useDates = () => dateFormats(useMember()?.timezone ?? 'UTC');
