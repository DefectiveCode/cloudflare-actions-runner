import type { ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Segmented } from '~/components/app/segmented';
import { failingChecks, PermissionFix } from '~/components/dashboard/permission-fix';
import { memberSignInPermission } from '~/lib/github-app';
import { liveKeys } from '~/lib/live/keys';
import { appAccessQuery } from '~/lib/snapshot';
import { roleOptions, type MemberSignIn as Setting, type Role } from '~/lib/team';
import { saveMemberSignIn } from '~/lib/team-actions';

const permission = [memberSignInPermission];

export function MemberSignIn({ signIn }: { signIn: Setting }): ReactNode {
    const queryClient = useQueryClient();
    const { data: access } = useQuery(appAccessQuery());
    const submit = useServerFn(saveMemberSignIn);
    const mutation = useMutation({
        mutationFn: (data: { enabled: boolean; role: Role }) => submit({ data }),
        onSettled: () => Promise.all([liveKeys.team, liveKeys.appAccess].map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
    });
    if (!signIn.available) return null;
    const shown = mutation.isPending ? mutation.variables : signIn;
    const missing = access ? failingChecks(access, permission).length > 0 : false;
    return (
        <div className="space-y-3 text-sm">
            {missing ? (
                <>
                    <p>
                        Letting members of <strong>{signIn.organization}</strong> sign in without an invite needs the Members permission, so the app
                        can check who belongs to the organization.
                    </p>
                    <PermissionFix access={access!} only={permission} />
                </>
            ) : (
                <>
                    <label className="flex cursor-pointer items-start gap-3">
                        <input
                            type="checkbox"
                            className="accent-primary mt-0.5 size-4 cursor-pointer"
                            checked={shown.enabled}
                            disabled={mutation.isPending || access === undefined}
                            onChange={(event) => mutation.mutate({ enabled: event.target.checked, role: signIn.role })}
                        />
                        <span>
                            <span className="block font-medium">Let members of {signIn.organization} sign in without an invite</span>
                            <span className="text-muted-foreground block text-xs">
                                Off by default. Anyone who belongs to the organization on GitHub signs in with the role below. People you invite are
                                unaffected, and someone who leaves the organization loses access at their next sign-in or within a day.
                            </span>
                        </span>
                    </label>
                    <div className="space-y-1.5">
                        <p aria-hidden="true" className="font-medium">
                            Role for members who sign in this way
                        </p>
                        <Segmented
                            label="Role for members who sign in without an invite"
                            value={shown.role}
                            options={roleOptions}
                            className="w-fit"
                            onChange={(role) => mutation.mutate({ enabled: signIn.enabled, role })}
                        />
                        <p className="text-muted-foreground text-xs">
                            Viewer can see runs, jobs, costs and health. Admin lets every member of the organization change runner limits and setup,
                            manage the team and uninstall, so choose it only if that is what you want.
                        </p>
                    </div>
                </>
            )}
            {mutation.error && (
                <p role="alert" className="text-destructive wrap-anywhere">
                    {mutation.error.message}
                </p>
            )}
            {mutation.isSuccess && (
                <p role="status" className="text-success">
                    Saved.
                </p>
            )}
        </div>
    );
}
