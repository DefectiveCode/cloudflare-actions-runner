import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useNotifiedMutation } from '~/lib/notify';
import { useRedirectLatch } from '~/lib/use-redirect-latch';
import { Field } from '~/components/app/field';
import { Segmented } from '~/components/app/segmented';
import { Help } from '~/components/dashboard/job-field';
import { OrganizationStatus } from '~/components/dashboard/organization-status';
import { Button } from '~/components/ui/button';
import { Icon } from '~/components/ui/icon';
import { validatedForm } from '~/lib/form';
import { appName, appNameLimit, appSchema } from '~/lib/github-app';
import { loginPattern, lookUpOrganization } from '~/lib/github-account';
import { startManifest } from '~/lib/snapshot';

const lookupDelayMs = 400;

const owners = [
    ['personal', 'Personal account'],
    ['organization', 'Organization'],
] as const;

type Owner = (typeof owners)[number][0];

function postManifest({ action, manifest }: { action: string; manifest: string }): void {
    const form = Object.assign(document.createElement('form'), { method: 'post', action });
    form.appendChild(Object.assign(document.createElement('input'), { type: 'hidden', name: 'manifest', value: manifest }));
    document.body.appendChild(form);
    form.submit();
}

function useOrganization(typed: string) {
    const login = typed.trim();
    const [settled, setSettled] = useState(login);
    useEffect(() => {
        const timer = window.setTimeout(() => setSettled(login), lookupDelayMs);
        return () => window.clearTimeout(timer);
    }, [login]);
    const lookup = useQuery({
        queryKey: ['github-organization', settled.toLowerCase()],
        queryFn: () => lookUpOrganization(settled),
        enabled: loginPattern.test(settled),
        staleTime: 5 * 60 * 1000,
    });
    const checking = login !== settled || lookup.isFetching;
    return { login, checking, result: checking ? undefined : lookup.data, error: checking ? null : lookup.error };
}

export function CreateAppForm({ organization, label }: { organization: string; label: string }): ReactNode {
    const [owner, setOwner] = useState<Owner>('organization');
    const [typed, setTyped] = useState(organization);
    const [name, setName] = useState('');
    const lookup = useOrganization(typed);
    const [redirecting, latch] = useRedirectLatch();
    const start = useServerFn(startManifest);
    const mutation = useNotifiedMutation({
        mutationFn: (data: { organization?: string; name: string }) => start({ data }),
        onSuccess: (manifest) => {
            latch();
            postManifest(manifest);
        },
        inlineError: true,
    });
    useEffect(() => setName(appName(location.host)), []);

    const confirmed = owner === 'personal' || lookup.result?.state === 'found';

    function create(event: FormEvent<HTMLFormElement>): void {
        event.preventDefault();
        if (!confirmed) return;
        const app = validatedForm(appSchema, event.currentTarget);
        if (app) mutation.mutate(app);
    }

    return (
        <form onSubmit={create} onInput={(event) => (event.target as HTMLInputElement).setCustomValidity('')} className="space-y-4">
            <div className="flex items-center gap-2">
                <Segmented label="Account that owns the app" value={owner} options={owners} onChange={setOwner} />
                <Help field="who owns the app">
                    The account that owns the app, and the only one whose repositories can use these runners. For an organization only its members can
                    sign in here; for a personal account only you can.
                </Help>
            </div>
            {owner === 'organization' ? (
                <div className="space-y-2">
                    <Field
                        name="organization"
                        label="GitHub organization"
                        help="The organization that will own the app, as in github.com/<name>. You need to be an owner, or a GitHub App manager for all of its apps."
                        value={typed}
                        onChange={(event) => setTyped(event.target.value)}
                        autoCapitalize="none"
                        autoComplete="off"
                        spellCheck={false}
                        className="font-mono"
                    />
                    <OrganizationStatus {...lookup} />
                </div>
            ) : (
                <p className="text-muted-foreground text-sm">
                    The app is private to your account, so only you can sign in with it. To invite others, use an organization.
                </p>
            )}
            <Field
                name="name"
                label="App name"
                help="GitHub shows this name, lowercased with dashes, when the app acts, such as on the checks it posts, and in your list of installed GitHub Apps."
                hint="Must be unique across GitHub."
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={appNameLimit}
                className="font-mono"
            />
            {mutation.error && (
                <p role="alert" className="text-destructive text-sm">
                    {mutation.error.message}
                </p>
            )}
            <Button
                type="submit"
                variant="brand"
                disabled={!confirmed}
                pending={mutation.isPending || redirecting}
                pendingText="Redirecting…"
                className="min-h-11"
            >
                <Icon name="github" size={16} />
                {label}
            </Button>
        </form>
    );
}
