import { useState, type ReactNode } from 'react';
import { AccountMenu } from '~/components/app/account-menu';
import { MobileMenu } from '~/components/app/mobile-menu';
import { SectionCard } from '~/components/app/section-card';
import { Brand, FooterLogo } from '~/components/app/shell';
import { SettingsHeader } from '~/components/app/settings-header';
import { InviteForm, Invites, Members } from '~/components/dashboard/team';
import { TeamSections } from '~/components/dashboard/team-sections';
import { JobSearch } from '~/components/dashboard/job-search';
import { Button } from '~/components/ui/button';
import { Fixtures, Specimen } from '~/components/playground/kit';
import {
    invites,
    lastAdmin,
    longApp,
    longMembers,
    manyMembers,
    members,
    noResults,
    access,
    registeredApp,
    searchResults,
    signIns,
    teamOf,
} from '~/lib/playground/settings';

export function TeamSection(): ReactNode {
    return (
        <Fixtures>
            {(
                [
                    ['organization app', registeredApp.app],
                    ['personal app, long owner', longApp.app],
                    ['no app', null],
                ] as const
            ).map(([title, app]) => (
                <Specimen key={title} title={`Invite form: ${title}`}>
                    <SectionCard title="Invite someone">
                        <InviteForm app={app} />
                    </SectionCard>
                </Specimen>
            ))}
            {(
                [
                    ['admins and a viewer', members],
                    ['last admin locked', lastAdmin],
                    ['long names', longMembers],
                    ['twenty-five members', manyMembers],
                ] as const
            ).map(([title, value]) => (
                <Specimen key={title} title={`Members: ${title}`}>
                    <SectionCard title="Members">
                        <Members members={value} />
                    </SectionCard>
                </Specimen>
            ))}
            {(
                [
                    ['sign-in on as Viewer', teamOf(signIns.viewer, members, invites), access.ok],
                    ['sign-in off, Members permission missing', teamOf(signIns.off, members, invites), access.appWithoutMembers],
                    ['personal account', teamOf(signIns.personal, members, invites), access.ok],
                ] as const
            ).map(([title, team, granted]) => (
                <Specimen key={title} title={`Settings → Team tab: ${title}`} note="The same sections the Team tab renders, under the settings tabs.">
                    <Fixtures
                        answers={[
                            [['team'], team],
                            [['app-access'], granted],
                            [['registered-app'], registeredApp],
                        ]}
                    >
                        <div className="space-y-4 sm:space-y-5">
                            <SettingsHeader />
                            <TeamSections />
                        </div>
                    </Fixtures>
                </Specimen>
            ))}
            <Specimen title="Pending invites">
                <SectionCard title="Pending invites">
                    <Invites invites={invites} />
                </SectionCard>
            </Specimen>
        </Fixtures>
    );
}

const searches = {
    results: (key: readonly unknown[]) => (key[0] === 'search' ? searchResults : undefined),
    nothing: (key: readonly unknown[]) => (key[0] === 'search' ? noResults : undefined),
    loading: () => undefined,
    failed: (key: readonly unknown[]) => (key[0] === 'search' ? new Error('Search failed.') : undefined),
};

export function SearchSection(): ReactNode {
    const [state, setState] = useState<keyof typeof searches>();
    return (
        <Specimen
            title="Search palette"
            note="Pick a state, then press the Search button (or ⌘K) that appears. Type a page word such as limits or team to see the Pages group."
        >
            <div className="flex flex-wrap items-center gap-2">
                {(Object.keys(searches) as (keyof typeof searches)[]).map((key) => (
                    <Button key={key} variant={state === key ? 'default' : 'outline'} size="sm" onClick={() => setState(key)}>
                        {key}
                    </Button>
                ))}
            </div>
            {state && (
                <Fixtures key={state} fallback={searches[state]}>
                    <JobSearch />
                </Fixtures>
            )}
        </Specimen>
    );
}

export function ChromeSection(): ReactNode {
    return (
        <Fixtures>
            <Specimen title="Header and footer pieces" note="The account menu shows from 768px up, the mobile menu below it.">
                <div className="bg-card flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3">
                    <Brand />
                    <div className="flex items-center gap-2">
                        <AccountMenu />
                        <MobileMenu />
                    </div>
                </div>
                <div className="bg-night rounded-xl px-4 py-3">
                    <FooterLogo />
                </div>
            </Specimen>
        </Fixtures>
    );
}
