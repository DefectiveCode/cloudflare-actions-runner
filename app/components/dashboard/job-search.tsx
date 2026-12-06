import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { JobBadge } from '~/components/dashboard/job-badge';
import { Button } from '~/components/ui/button';
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandLoading } from '~/components/ui/command';
import { DialogClose } from '~/components/ui/dialog';
import { Icon } from '~/components/ui/icon';
import { Skeleton } from '~/components/ui/skeleton';
import { useDates } from '~/lib/dates';
import { useIsAdmin } from '~/lib/member';
import { matchingPages } from '~/lib/pages';
import { preselected } from '~/lib/preselection';
import { searchSchema, type SearchHit, type SearchResults } from '~/lib/search';
import { searchQuery } from '~/lib/snapshot';
import { cn } from '~/lib/utils';

const subscribe = () => () => {};
const isApple = () => /Mac|iPhone|iPad/.test(navigator.platform);

type Group = {
    key: keyof SearchResults;
    heading: string;
    icon: string;
    title: (hit: SearchHit) => string;
    note: (hit: SearchHit) => string;
};

const searchGroups: Group[] = [
    {
        key: 'pullRequests',
        heading: 'Pull requests',
        icon: 'code-pull-request',
        title: ({ prNumber, title, branch }) => `#${prNumber} ${title || branch}`,
        note: ({ workflow }) => workflow,
    },
    {
        key: 'runs',
        heading: 'Runs',
        icon: 'circle-play',
        title: ({ title, workflow, runId }) => title || workflow || `Run ${runId}`,
        note: ({ workflow, runId }) => `${workflow} #${runId}`.trim(),
    },
    { key: 'jobs', heading: 'Jobs', icon: 'gear', title: ({ name }) => name, note: ({ workflow }) => workflow },
    { key: 'branches', heading: 'Branches', icon: 'code-branch', title: ({ branch }) => branch, note: () => '' },
];

const hitKey = (group: Group, { repoId, runId, jobId }: SearchHit) => `${group.key}:${repoId}:${runId}:${jobId}`;

function SearchHitRow({ hit, group }: { hit: SearchHit; group: Group }): ReactNode {
    const { shortDate, clock } = useDates();
    const note = group.note(hit);
    return (
        <>
            <Icon name={group.icon} size={14} className="text-muted-foreground mt-0.5 shrink-0 self-start" />
            <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-2">
                    <span className="truncate font-medium" title={group.title(hit)}>
                        {group.title(hit)}
                    </span>
                    {note && <span className="text-muted-foreground max-w-[40%] shrink-0 truncate text-xs">{note}</span>}
                </span>
                <span className="text-muted-foreground flex min-w-0 gap-1.5 font-mono text-xs">
                    <span className="truncate">{hit.repository}</span>
                    {group.key !== 'branches' && <span className="truncate">· {hit.branch}</span>}
                    <span className="shrink-0">· {hit.sha.slice(0, 7)}</span>
                </span>
            </span>
            <span className="flex shrink-0 flex-col items-end gap-0.5 text-xs">
                <JobBadge result={hit.result} compact />
                <span className="text-muted-foreground tabular-nums">
                    {shortDate(hit.at)} {clock(hit.at)}
                </span>
            </span>
        </>
    );
}

export function JobSearch(): ReactNode {
    const navigate = useNavigate();
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [selected, setSelected] = useState('');
    const trigger = useRef<HTMLButtonElement>(null);
    const matched = matchingPages(query, useIsAdmin());
    const apple = useSyncExternalStore(subscribe, isApple, () => true);
    const { data: found, isPending, isError, isPlaceholderData } = useQuery({ ...searchQuery(query), enabled: open });
    const hits =
        found && !isPlaceholderData
            ? searchGroups.flatMap((group) => found[group.key].map((hit) => ({ ...hit, key: hitKey(group, hit) })))
            : undefined;
    const first = preselected(query, matched, hits);
    const moved = useRef(false);
    useEffect(() => {
        if (first && first !== selected && !moved.current) setSelected(first);
    }, [first, selected]);
    const focusTrigger = (event: Event) => {
        event.preventDefault();
        trigger.current?.focus({ preventScroll: true });
    };
    function toggle(next: boolean): void {
        if (next) {
            moved.current = false;
            setQuery('');
            setSelected('');
        }
        setOpen(next);
    }
    useEffect(() => {
        const shortcut = (event: KeyboardEvent) => {
            if (event.repeat || event.isComposing || event.altKey || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k') {
                return;
            }
            event.preventDefault();
            toggle(!open);
        };
        window.addEventListener('keydown', shortcut);
        return () => window.removeEventListener('keydown', shortcut);
    }, [open]);
    function openHit(group: Group, { repoId, runId, jobId }: SearchHit): void {
        if (isPlaceholderData) return;
        setOpen(false);
        void navigate({ to: '/runs/$repoId/$runId', params: { repoId, runId }, search: group.key === 'jobs' ? { job: jobId } : {} });
    }
    return (
        <>
            <Button
                ref={trigger}
                variant="outline"
                aria-label="Search"
                aria-keyshortcuts="Meta+K Control+K"
                className="min-h-10 max-md:size-10.5 max-md:has-[>svg]:px-0"
                onClick={() => toggle(true)}
            >
                <Icon name="search" size={14} />
                <span className="max-md:hidden">Search</span>
                <kbd aria-hidden="true" className="text-muted-foreground rounded border px-1.5 font-sans text-xs max-md:hidden">
                    {apple ? '⌘K' : 'Ctrl K'}
                </kbd>
            </Button>
            <CommandDialog
                open={open}
                onOpenChange={toggle}
                title="Search"
                description="Search for a page, or by pull request, run or job ID, commit, branch, repository, workflow or job name."
                commandProps={{
                    shouldFilter: false,
                    value: selected,
                    onValueChange: setSelected,
                    label: 'Search',
                    onKeyDown: (event) => {
                        if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key) || (event.ctrlKey && 'njp'.includes(event.key))) {
                            moved.current = true;
                        }
                    },
                    onPointerMove: () => {
                        moved.current = true;
                    },
                }}
                contentProps={{
                    className: 'top-[8dvh] translate-y-0 gap-0 overflow-hidden rounded-xl p-0 sm:max-w-2xl',
                    onCloseAutoFocus: focusTrigger,
                }}
            >
                <CommandInput
                    value={query}
                    onValueChange={(value) => {
                        moved.current = false;
                        setQuery(value);
                        setSelected('');
                    }}
                    placeholder="Page, PR #, commit, branch, job or run…"
                    maxLength={searchSchema.shape.query.maxLength!}
                    className="text-base"
                />
                <CommandList className="max-h-[min(32rem,68dvh)]">
                    {matched.length > 0 && (
                        <CommandGroup heading="Pages">
                            {matched.map(({ to, title }) => (
                                <CommandItem
                                    key={to}
                                    value={to}
                                    className="min-h-11 gap-3"
                                    onSelect={() => {
                                        setOpen(false);
                                        void navigate({ to });
                                    }}
                                >
                                    <Icon name="arrow-right" size={14} className="text-muted-foreground shrink-0" />
                                    <span className="font-medium">{title}</span>
                                </CommandItem>
                            ))}
                        </CommandGroup>
                    )}
                    {isPending && (
                        <CommandLoading label="Searching…">
                            <span className="block space-y-2 px-3">
                                <Skeleton className="h-9 w-full" />
                                <Skeleton className="h-9 w-full" />
                                <Skeleton className="h-9 w-full" />
                                <span className="sr-only">Searching…</span>
                            </span>
                        </CommandLoading>
                    )}
                    {isError && (
                        <p role="alert" className="text-destructive py-6 text-center text-sm">
                            Search failed. Try again.
                        </p>
                    )}
                    {found && (
                        <CommandEmpty>
                            <span className="block font-medium">{query.trim() ? `Nothing matches “${query}”` : 'No jobs yet'}</span>
                            <span className="text-muted-foreground mt-1 block text-xs">
                                {query.trim()
                                    ? 'Try a PR number, 4+ characters of a commit, or a branch.'
                                    : 'Pull requests, runs and jobs show here once a job arrives.'}
                            </span>
                        </CommandEmpty>
                    )}
                    {found &&
                        searchGroups.map(
                            (group) =>
                                found[group.key].length > 0 && (
                                    <CommandGroup
                                        key={group.key}
                                        heading={group.heading}
                                        className={cn('transition-opacity', isPlaceholderData && 'opacity-60')}
                                    >
                                        {found[group.key].map((hit) => {
                                            const key = hitKey(group, hit);
                                            return (
                                                <CommandItem
                                                    key={key}
                                                    value={key}
                                                    className="min-h-12 gap-3 py-2"
                                                    onSelect={() => openHit(group, hit)}
                                                >
                                                    <SearchHitRow hit={hit} group={group} />
                                                </CommandItem>
                                            );
                                        })}
                                    </CommandGroup>
                                )
                        )}
                </CommandList>
                <div className="text-muted-foreground bg-muted flex items-center justify-between gap-3 border-t px-3 py-1 text-xs">
                    <span>↑ ↓ to move · Enter to open</span>
                    <DialogClose asChild>
                        <Button variant="ghost" className="min-h-10">
                            Close <kbd className="font-sans">Esc</kbd>
                        </Button>
                    </DialogClose>
                </div>
            </CommandDialog>
        </>
    );
}
