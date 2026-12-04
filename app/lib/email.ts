export const sendHour = 8;

export const reportTypes = ['weekly', 'daily', 'upgrade'] as const;

export type ReportType = (typeof reportTypes)[number];

export const reportNames: Record<ReportType, string> = { weekly: 'Weekly report', daily: 'Daily report', upgrade: 'Upgrade notices' };

export const reportHelp: Record<ReportType, string> = {
    weekly: `Mondays at 0${sendHour}:00, covering the week before.`,
    daily: `Every day at 0${sendHour}:00, covering the day before. Nothing is sent for a day without activity.`,
    upgrade: 'When a newer version of this installation is available. Admins only.',
};

export type Subscriptions = Readonly<Record<ReportType, boolean>>;

export const defaultSubscriptions: Subscriptions = { weekly: false, daily: false, upgrade: true };

export const emailPaths = {
    verify: '/email/verify',
    unsubscribe: '/email/unsubscribe',
    logo: '/email/mark.png',
    preview: '/settings/email/preview',
} as const;

export type LinkPurpose = 'verify' | 'unsubscribe';

export const oneClickBody = 'List-Unsubscribe=One-Click';

export type EmailSettings = Readonly<{
    available: boolean;
    enabled: boolean;
    from: string | null;
    timeZone: string | null;
    address: string | null;
    verified: boolean;
    suggested: string | null;
    subscriptions: Subscriptions;
}>;

export type EmailLink = Readonly<{ address?: string; type?: ReportType }>;

export type SendFailure = Readonly<{
    type: ReportType;
    period: string;
    name: string;
    state: 'failed' | 'unknown' | 'unprepared';
    attempts: number;
    error: string | null;
    at: string;
}>;

export type UpgradeRelease = Readonly<{ version: string; url: string }>;
