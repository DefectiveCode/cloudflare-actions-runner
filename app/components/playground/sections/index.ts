import type { ComponentType } from 'react';
import { ChartSection, HistorySection, ProblemsSection, SummarySection } from './activity';
import { BoardSection, EstimateSection } from './board';
import { EmailsSection } from './emails';
import { HealthSection, NoticesSection } from './health';
import { ChromeSection, SearchSection, TeamSection } from './people';
import { RunSection } from './run';
import { SettingsSection, SetupSection } from './setup';
import { BasicsSection, LoadingSection } from './states';

export const sections: readonly (readonly [string, string, ComponentType])[] = [
    ['summary', 'Summary cards', SummarySection],
    ['chart', 'Activity chart', ChartSection],
    ['board', 'Live board', BoardSection],
    ['estimate', 'Estimate bar', EstimateSection],
    ['problems', 'Runner problems', ProblemsSection],
    ['history', 'History', HistorySection],
    ['run', 'Run page', RunSection],
    ['health', 'Health', HealthSection],
    ['notices', 'Banners and notices', NoticesSection],
    ['setup', 'Setup', SetupSection],
    ['settings', 'Settings and email', SettingsSection],
    ['team', 'Team', TeamSection],
    ['search', 'Search', SearchSection],
    ['emails', 'Email templates', EmailsSection],
    ['loading', 'Loading and errors', LoadingSection],
    ['basics', 'Small pieces', BasicsSection],
    ['chrome', 'Header and menus', ChromeSection],
];
