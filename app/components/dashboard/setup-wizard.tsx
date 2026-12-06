import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { PageSection } from '~/components/app/page-section';
import { HealthStrip } from '~/components/dashboard/health-strip';
import { failingChecks } from '~/components/dashboard/permission-fix';
import { SetupStatus } from '~/components/dashboard/setup-status';
import { EmailStep, GitHubStep, LimitsStep, RepositoriesStep, TeamStep, TestStep } from '~/components/dashboard/setup-steps';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Icon } from '~/components/ui/icon';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '~/components/ui/tabs';
import { emailSettingsQuery } from '~/lib/email-actions';
import { currentStep, isReachable, nextStep, reachableStep, setupComplete, setupSteps, type Onboarding, type StepId } from '~/lib/onboarding';
import { appAccessQuery, appDeletedQuery } from '~/lib/snapshot';
import { teamStarted } from '~/lib/team';
import { teamQuery } from '~/lib/team-actions';
import { cn } from '~/lib/utils';
import type { Snapshot } from '~/lib/activity';

export function SetupWizard({ snapshot }: { snapshot: Snapshot }): ReactNode {
    const { installation, health, snapshotAt } = snapshot;
    const { data: deleted = false } = useQuery({ ...appDeletedQuery(installation.appSlug), enabled: installation.appSlug !== null });
    const { data: access } = useQuery({ ...appAccessQuery(), enabled: installation.appSlug !== null && !deleted });
    const email = useQuery(emailSettingsQuery());
    const { data: team } = useQuery(teamQuery());
    const checkable = installation.appSlug !== null && !deleted;
    const permissions: Onboarding['permissions'] =
        !checkable || access === null ? 'ok' : access === undefined ? 'unknown' : failingChecks(access).length ? 'missing' : 'ok';
    const onboarding: Onboarding = {
        ...snapshot.onboarding,
        ...(deleted && { githubApp: 'none', repositories: 0 }),
        emailOn: email.data?.enabled,
        teamInvited: teamStarted(team),
        permissions,
    };
    const [selected, setSelected] = useState<StepId | null>(null);
    const [revisit] = useState(() => setupComplete(snapshot.onboarding));
    const current = currentStep(onboarding);
    const reachable = reachableStep(onboarding);
    const active = selected && isReachable(selected, onboarding) ? selected : setupSteps[current].id;

    const advance = (id: StepId) => () => {
        const next = nextStep(id);
        setSelected(isReachable(next, onboarding) ? next : null);
    };

    const panels: Record<StepId, ReactNode> = {
        github: (
            <GitHubStep
                organization={installation.organization}
                registered={onboarding.githubApp === 'registered'}
                done={setupSteps[0].done(onboarding)}
                deleted={deleted}
                onContinue={() => setSelected(null)}
            />
        ),
        repositories: <RepositoriesStep installation={installation} done={onboarding.repositories > 0} onContinue={advance('repositories')} />,
        limits: <LimitsStep limits={snapshot.limits} onSaved={advance('limits')} />,
        team: <TeamStep done={onboarding.teamInvited === true} onContinue={advance('team')} />,
        email: <EmailStep query={email} onContinue={advance('email')} />,
        test: <TestStep firstJob={onboarding.firstJob} />,
    };

    if (revisit && !deleted) {
        return (
            <PageSection
                heading={
                    <div className="flex flex-wrap items-end justify-between gap-x-5 gap-y-2">
                        <div>
                            <h1 className="page-title">Setup</h1>
                            <p className="text-muted-foreground mt-2 text-sm">
                                Everything below was set up. Each row links to where you change it now.
                            </p>
                        </div>
                        <Button asChild variant="outline" className="min-h-11">
                            <Link to="/">Go to dashboard</Link>
                        </Button>
                    </div>
                }
            >
                <HealthStrip health={health} installation={installation} snapshotAt={snapshotAt} />
                <SetupStatus installation={installation} limits={snapshot.limits} onboarding={onboarding} team={team} email={email.data} />
            </PageSection>
        );
    }

    return (
        <PageSection
            heading={
                <div className="flex flex-wrap items-end justify-between gap-x-5 gap-y-2">
                    <div>
                        <h1 className="page-title">Set up your runners</h1>
                        <p className="text-muted-foreground mt-2 text-sm">
                            Four required steps, plus optional team invites and email reports. Progress is saved, so you can close this tab and come
                            back.
                        </p>
                    </div>
                    <Button asChild variant="outline" className="min-h-11">
                        <Link to="/">Go to dashboard</Link>
                    </Button>
                </div>
            }
        >
            <HealthStrip health={health} installation={installation} snapshotAt={snapshotAt} />
            <Tabs
                value={active}
                onValueChange={(step) => setSelected(step as StepId)}
                orientation="vertical"
                className="gap-4 sm:gap-5 md:flex-row md:items-start"
            >
                <TabsList aria-label="Setup steps" className="grid grid-cols-6 md:flex md:w-56 md:shrink-0 md:flex-col">
                    {setupSteps.map((step, index) => {
                        const done = step.done(onboarding);
                        return (
                            <TabsTrigger
                                key={step.id}
                                value={step.id}
                                disabled={!step.optional && index > reachable}
                                className="min-h-11 flex-col justify-start gap-1.5 px-0 text-center text-[11px] leading-4 md:flex-row md:gap-3 md:px-3 md:text-left md:text-sm"
                            >
                                <span
                                    aria-hidden="true"
                                    className={cn(
                                        'grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold',
                                        done ? 'bg-success-surface text-success' : 'bg-muted text-muted-foreground',
                                        !done && index === current && 'bg-primary text-primary-foreground'
                                    )}
                                >
                                    {done ? <Icon name="check" size={12} /> : index + 1}
                                </span>
                                {step.title}
                                <span className="sr-only">
                                    {done ? ', done' : step.optional ? ', optional' : index > reachable ? ', locked' : ', current'}
                                </span>
                            </TabsTrigger>
                        );
                    })}
                </TabsList>
                {setupSteps.map((step, index) => (
                    <TabsContent key={step.id} value={step.id}>
                        <Card className="max-w-2xl">
                            <CardHeader>
                                <p className="eyebrow">
                                    Step {index + 1} of {setupSteps.length}
                                    {step.optional && ' · Optional'}
                                </p>
                                <CardTitle className="text-2xl">
                                    <h2>{step.title}</h2>
                                </CardTitle>
                            </CardHeader>
                            <CardContent className="space-y-4">{panels[step.id]}</CardContent>
                        </Card>
                    </TabsContent>
                ))}
            </Tabs>
        </PageSection>
    );
}
