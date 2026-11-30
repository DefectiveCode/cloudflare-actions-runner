import { useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { HealthStrip } from '~/components/dashboard/health-strip';
import { GitHubStep, LimitsStep, RepositoriesStep, TestStep } from '~/components/dashboard/setup-steps';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Icon } from '~/components/ui/icon';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '~/components/ui/tabs';
import { currentStep, newInstallation, onboardingHealth, saveOnboarding, setupSteps, type Onboarding, type StepId } from '~/lib/onboarding';
import { snapshotQuery } from '~/lib/snapshot';
import { cn } from '~/lib/utils';
import type { Snapshot } from '~/lib/activity';

export function SetupWizard({ snapshot }: { snapshot: Snapshot }): ReactNode {
    const { onboarding, installation, health, snapshotAt } = snapshot;
    const queryClient = useQueryClient();
    const navigate = useNavigate();
    const [selected, setSelected] = useState<StepId | null>(null);
    const current = currentStep(onboarding);
    const active = selected ?? setupSteps[current].id;

    function advance(change: Partial<Onboarding>, stay: StepId | null = null): Promise<void> {
        saveOnboarding({ ...onboarding, ...change });
        setSelected(stay);
        return queryClient.invalidateQueries({ queryKey: snapshotQuery().queryKey });
    }

    const panels: Record<StepId, ReactNode> = {
        github: (
            <GitHubStep
                done={onboarding.githubApp === 'registered'}
                onCreate={() => advance({ githubApp: 'registered' })}
                onContinue={() => setSelected(null)}
            />
        ),
        repositories: (
            <RepositoriesStep
                installation={installation}
                done={onboarding.repositories > 0}
                onInstall={() => advance({ repositories: installation.repositories.length }, 'repositories')}
                onContinue={() => setSelected(null)}
            />
        ),
        limits: <LimitsStep onSaved={() => advance({ limitsConfirmed: true })} />,
        test: <TestStep firstJob={onboarding.firstJob} onRun={(firstJob) => advance({ firstJob }, 'test')} />,
    };

    return (
        <>
            <div className="flex flex-wrap items-end justify-between gap-x-5 gap-y-2 pb-1">
                <div>
                    <h1 className="text-4xl font-semibold tracking-tight">Set up your runners</h1>
                    <p className="text-muted-foreground mt-2 text-sm">Four steps. Progress is saved, so you can close this tab and come back.</p>
                </div>
                <Button asChild variant="outline" className="min-h-11">
                    <Link to="/">Go to dashboard</Link>
                </Button>
            </div>
            <HealthStrip
                health={{ status: onboardingHealth(onboarding), lastEventAt: onboarding.firstJob === 'none' ? null : health.lastEventAt }}
                installation={{ ...installation, repositories: installation.repositories.slice(0, onboarding.repositories) }}
                snapshotAt={snapshotAt}
            />
            <Tabs
                value={active}
                onValueChange={(step) => setSelected(step as StepId)}
                orientation="vertical"
                className="gap-4 sm:gap-5 md:flex-row md:items-start"
            >
                <TabsList aria-label="Setup steps" className="grid grid-cols-4 md:flex md:w-56 md:shrink-0 md:flex-col">
                    {setupSteps.map((step, index) => {
                        const done = step.done(onboarding);
                        return (
                            <TabsTrigger
                                key={step.id}
                                value={step.id}
                                disabled={index > current}
                                className="min-h-11 flex-col justify-start gap-1.5 px-1 text-center text-xs leading-4 md:flex-row md:gap-3 md:px-3 md:text-left md:text-sm"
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
                                <span className="sr-only">{done ? ', done' : index > current ? ', locked' : ', current'}</span>
                            </TabsTrigger>
                        );
                    })}
                </TabsList>
                {setupSteps.map((step, index) => (
                    <TabsContent key={step.id} value={step.id}>
                        <Card className="max-w-2xl gap-4 py-5">
                            <CardHeader className="px-4 sm:px-5">
                                <p className="eyebrow">
                                    Step {index + 1} of {setupSteps.length}
                                </p>
                                <CardTitle className="text-2xl">
                                    <h2>{step.title}</h2>
                                </CardTitle>
                            </CardHeader>
                            <CardContent className="space-y-4 px-4 sm:px-5">{panels[step.id]}</CardContent>
                        </Card>
                    </TabsContent>
                ))}
            </Tabs>
            <div className="flex flex-wrap gap-2">
                <Button variant="ghost" className="text-muted-foreground min-h-11" onClick={() => advance(newInstallation)}>
                    Restart mock setup
                </Button>
                <Button
                    variant="ghost"
                    className="text-muted-foreground min-h-11"
                    onClick={() => advance({ ownerKeySet: false }).then(() => navigate({ to: '/sign-in' }))}
                >
                    Preview: key missing
                </Button>
            </div>
        </>
    );
}
