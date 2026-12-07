# Introduction

Cloudflare Actions Runner runs your GitHub Actions jobs on Linux x64 [Cloudflare Containers](https://developers.cloudflare.com/containers/) in your own Cloudflare account.

Each queued job gets its own just-in-time runner, built from GitHub’s [official runner image](https://github.com/actions/runner/releases/tag/v2.338.2). The runner takes one job and is removed. One Worker serves the dashboard, receives GitHub’s webhooks and starts the containers. There is no separate server to run.

# Requirements

- A Cloudflare account on the [Workers Paid plan](https://developers.cloudflare.com/workers/platform/pricing/), which includes [Containers](https://developers.cloudflare.com/containers/platform/pricing/).
- A GitHub or GitLab account connected to Cloudflare. The Deploy button copies the source into a repository there and builds your Worker from it.
- A GitHub **organization**, or your personal account, where you can create and install a GitHub App. A [private app](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/making-a-github-app-public-or-private) on a personal account signs in only its owner, so use an organization to invite others.

# Installation

## Deploy

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/DefectiveCode/cloudflare-actions-runner)

Cloudflare [clones the repository](https://developers.cloudflare.com/workers/platform/deploy-buttons/) into your Git account, then builds and deploys it. There are no keys to enter. The deploy creates one Worker, its Durable Objects with SQLite storage, and a container application for your runners.

To deploy from your own machine instead, install [Bun](https://bun.sh/), Node.js and Docker, then run these in a copy of the repository:

```sh
bun install --frozen-lockfile
bun run deploy
```

## Pre-release installations

An installation made from a pre-release build cannot be upgraded. Deploying this version over it permanently deletes its stored data, including run history and the GitHub App’s credentials. Claim it again, create a new GitHub App, and delete the old one on GitHub.

## Claim the installation

You sign in with GitHub. A new installation has no accounts.

1. Open your Worker’s URL. The Worker writes a setup code to its logs.
2. In the Cloudflare dashboard, open your Worker’s logs and copy the newest line starting with `Setup code:`.
3. Paste the code.
4. Create the GitHub App, then **Sign in with GitHub**. The first account to sign in from this browser is the first admin.

Only people who can read your Worker’s logs can claim it. **Write a new code to the logs** logs another code without cancelling earlier ones. A code expires after 24 hours. Once you enter it you have 30 minutes, or what is left of the code’s 24 hours, to finish claiming. Claiming invalidates every code. Claim right after you deploy.

If every admin is locked out, set the Worker variable `RESET_OWNER` to `true` and redeploy. Every account, session and invite is removed once per deployed version and a new setup code is logged. The GitHub App and run history stay, so the claim goes straight to **Sign in with GitHub**. If the app was deleted on GitHub, you create it again first. Remove the variable after claiming, or the next deploy resets again.

## Connect GitHub

Creating the app is part of claiming. Afterwards the setup guide at `/setup` walks through the next steps, in this order: **Connect GitHub**, **Choose repositories**, **Runner limits**, **Invite your team** (optional), **Email reports** (optional) and **Run a test**. Skipping an optional step never blocks finishing. The guide’s first step stays open while GitHub shows a required permission as missing, with numbered steps and links to fix it. The demo’s progress appears inside the **Run a test** step, with **Open run** and **View on GitHub** opening new tabs. Once setup is complete, `/setup` shows a status list with one row per step instead, each linking to where you change it now (**Settings** > **Limits**, **Team**, **Installation**, or **Health**).

1. Choose **Personal account** or **Organization**. For an organization, enter its login and check that the name and picture shown are the right one. Enter an app name that is unused on GitHub.
2. GitHub creates a private app from a [manifest](https://docs.github.com/en/apps/sharing-github-apps/registering-a-github-app-from-a-manifest). Its private key and webhook secret are stored in your Worker’s Durable Object. You need no personal access token and no repository webhook.

The app asks for:

- **Administration** (write), to register a one-time runner on the repository that has a waiting job.
- **Actions** (write), to follow whether each job is queued, running or finished, and to start the demo workflow (`.github/workflows/defective-runners-demo.yml`) when an admin presses **Run the demo** in the setup guide. Write access is what GitHub requires to dispatch a workflow. An app created with read access needs write access granted in the app’s settings on GitHub, then accepted for the installation; until then the demo button cannot start a run.
- **Contents** (read), to read the workflow file and draw how a run’s jobs connect. An app created before this permission was added needs it granted in the app’s settings on GitHub, then accepted for the installation.
- **Checks** (write), to post one “Defective Runners” check on each commit that used your runners, covering every workflow run on it and linking to the run page here. It succeeds when the runners did their part and fails only for a runner problem. An app created before this permission was added needs it granted in the app’s settings on GitHub, then accepted for the installation; until then no check is posted.
- **Members** (organization, read), to check that someone who signs in belongs to your organization. It is only used when an admin turns on **Sign in without an invite** (see Team), and the permission is not required until then. An app created before this permission was added needs it granted in the app’s settings on GitHub, then accepted for the installation.
- **Metadata** (read), to list the repositories the app is installed on.
- **Workflow job** and **workflow run** events, to start runners and link jobs to their branch, commit and pull request.

## Choose repositories

Install the app on the repositories that may use these runners. You can change the selection later in your organization’s GitHub settings.

## Set runner limits

Admins change these under **Settings → Limits** (`/settings/limits`). The setup guide shows the same form.

| Limit              | Default | Minimum | What it means                                                                                         |
| ------------------ | ------- | ------- | ----------------------------------------------------------------------------------------------------- |
| Concurrent runners | 2       | 1       | Runner containers that can exist at the same time. Other jobs wait in the queue.                      |
| Unclaimed timeout  | 5 min   | 1 min   | How long a started runner may wait for GitHub to give it a job. It cannot exceed the lifetime.        |
| Maximum lifetime   | 60 min  | 1 min   | Total time from launch, including startup. A runner still working then is stopped and its job fails.  |
| Retries            | 3       | 0       | Replacement attempts when a runner fails before picking up a job. Saving the limits resets the count. |

The app sets no maximums. Your Cloudflare account’s [container limits](https://developers.cloudflare.com/containers/platform/limits/#account-limits) also bound how many runners can run, and GitHub applies its own [Actions limits](https://docs.github.com/en/actions/reference/limits).

Two more settings sit in the same place:

- **Allow runs from forked pull requests** is off by default. While it is off, a job from a forked pull request never gets a runner and the dashboard shows it as blocked. GitHub keeps it queued until it [fails it after 24 hours](https://docs.github.com/en/actions/reference/runners/self-hosted-runners). Forks run untrusted code on your Cloudflare account, and GitHub recommends [not using self-hosted runners for public repositories](https://docs.github.com/en/actions/reference/security/secure-use). On public repositories, also [require approval for outside contributors’ workflows](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository#controlling-changes-from-forks-to-workflows-in-public-repositories), because a fork can name another run’s label.
- **Monthly spending cap (USD)** is optional and empty by default. Once the month’s estimated cost reaches it, no new runners launch. Running jobs finish and queued jobs wait until the next month or a higher cap. Months start at 00:00 UTC on the 1st, and each runner’s running time counts toward the month it ran in. The dashboard warns at 80%. The estimate is not your Cloudflare invoice.

The app registers at most 1,200 runners in any five minutes, below GitHub’s [limit of 1,500](https://docs.github.com/en/actions/reference/limits). If GitHub rate limits a registration, it waits as long as GitHub asks.

## Run a test

Add a label from [Machine types](#machine-types) to a job and run it:

```yaml
jobs:
    test:
        runs-on: cloudflare=${{ github.run_id }}/runner=standard-2
        steps:
            - run: echo "Running on Cloudflare"
```

The installation is verified once a job succeeds, its container stops and GitHub no longer lists the runner.

# Usage

## Machine types

The label is `cloudflare=<run_id>/runner=<instance>`, where `<instance>` is one of Cloudflare’s named [instance types](https://developers.cloudflare.com/containers/platform/limits/#instance-types). Use it as the job’s only label. Jobs with any other label are ignored.

| Instance type | vCPU | Memory  | Disk  | Up to, per hour | Line                                                         |
| ------------- | ---- | ------- | ----- | --------------- | ------------------------------------------------------------ |
| `lite`        | 1/16 | 256 MiB | 2 GB  | under $0.01     | `runs-on: cloudflare=${{ github.run_id }}/runner=lite`       |
| `basic`       | 1/4  | 1 GiB   | 4 GB  | $0.03           | `runs-on: cloudflare=${{ github.run_id }}/runner=basic`      |
| `standard-1`  | 1/2  | 4 GiB   | 8 GB  | $0.07           | `runs-on: cloudflare=${{ github.run_id }}/runner=standard-1` |
| `standard-2`  | 1    | 6 GiB   | 12 GB | $0.13           | `runs-on: cloudflare=${{ github.run_id }}/runner=standard-2` |
| `standard-3`  | 2    | 8 GiB   | 16 GB | $0.22           | `runs-on: cloudflare=${{ github.run_id }}/runner=standard-3` |
| `standard-4`  | 4    | 12 GiB  | 20 GB | $0.40           | `runs-on: cloudflare=${{ github.run_id }}/runner=standard-4` |

The runner image must fit on the instance’s disk along with everything the job writes, so the smaller types suit only very light jobs.

### Custom sizes

Give all three of `cpu`, `ram` and `disk` instead of `runner=`:

```yaml
runs-on: cloudflare=${{ github.run_id }}/cpu=2/ram=8/disk=16
```

| Key    | Unit | Minimum        |
| ------ | ---- | -------------- |
| `cpu`  | vCPU | 0.0625 (1/16)  |
| `ram`  | GiB  | 0.25 (256 MiB) |
| `disk` | GB   | 2              |

Decimals such as `cpu=0.5` work and the order does not matter. A label with a missing or unknown key, a value below the minimum, or `runner=` mixed in is ignored. Maximums are your account’s [Cloudflare limits](https://developers.cloudflare.com/containers/platform/limits/#account-limits): a size over them shows as “Failed to start”.

## What happens to a job

1. GitHub tells your Worker that a job with a matching label is queued.
2. If a slot is free, the Worker registers a one-time runner on that repository and starts a container for it.
3. The runner takes one job. When the job completes, the container is stopped and its disk is discarded.

Every job starts on a fresh disk, so nothing carries over between jobs. The image is GitHub’s runner image, not the image behind GitHub-hosted `ubuntu-latest`, so install the tools your job needs with setup actions or a job container.

## Docker

Each runner starts a Docker daemon before it takes its job, so [`services:`](https://docs.github.com/en/actions/tutorials/use-containerized-services/use-docker-service-containers), [`container:`](https://docs.github.com/en/actions/how-tos/write-workflows/choose-where-workflows-run/run-jobs-in-a-container) and steps that run Docker work. A runner whose daemon exits during startup stops without taking a job. A database service needs `standard-1` or larger in practice, because of memory.

## Cost estimates

The hourly figures above and the amounts in the dashboard are upper-bound estimates from the instance’s vCPU, memory and disk at Cloudflare’s [list prices](https://developers.cloudflare.com/containers/platform/pricing/) as of 2026-11-13: $0.000020 per vCPU-second, $0.0000025 per GiB-second of memory and $0.00000007 per GB-second of disk.

They count from container launch to stop and assume full CPU. They leave out your plan’s monthly fee and included allowances, Workers and Durable Object usage, logs and network egress. They are not an invoice; check your Cloudflare bill.

## Team

Everyone signs in with GitHub. Invite others by GitHub username on the **Team** tab under **Settings**.

| Role   | Can                                                                       |
| ------ | ------------------------------------------------------------------------- |
| Admin  | Everything, including runner limits, the team, GitHub setup and uninstall |
| Viewer | Read the dashboard, runs, logs, artifacts, health and workflow builder    |

The GitHub App is private, so [only members of the organization that owns it can authorize it](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/making-a-github-app-public-or-private). The app’s callback URL uses the hostname you created it from, so sign in with GitHub on that hostname.

Removing a member signs them out everywhere. The last admin cannot be removed or made a viewer.

### Sign in without an invite

For an app owned by an organization, an admin can turn on **Sign in without an invite** on the **Team** tab (it is also offered in the setup guide’s **Invite your team** step). It is off by default. When it is on, anyone who belongs to the organization signs in with GitHub and gets the role you choose, **Viewer** by default. Choosing **Admin** makes every member of the organization an admin, so choose it only if that is what you want. The setting is hidden for an app owned by a personal account.

The app checks membership with [`GET /orgs/{org}/members/{username}`](https://docs.github.com/en/rest/orgs/members#check-organization-membership-for-a-user) using its installation token. GitHub documents this as checking whether a user is, publicly or privately, a member of the organization, and requires the **Members** organization permission (read). A `204` means a member and a `404` means the user is not a member, which includes outside collaborators. A `302` means GitHub could not answer for the app, for example because it lacks the permission; the app does not follow it and refuses the sign-in.

The setting cannot be turned on until the app has the Members permission; until then the Team tab shows the steps to grant it. People you invite are unaffected by membership. People admitted this way are checked again at each sign-in and at least once a day. An auto-admitted member must be confirmed as a member at every sign-in; if GitHub cannot confirm it, the sign-in is refused. Someone who has left the organization is removed and signed out everywhere, found by their linked GitHub account even if they renamed it. The last admin is never removed, but if they have left or cannot be confirmed they are refused sign-in and their record stays; recover with `RESET_OWNER` (see above). The daily review changes nothing when GitHub cannot be reached.

## Stored history

Jobs, runs and launches are kept indefinitely in one SQLite-backed Durable Object, which is [limited to 10 GB](https://developers.cloudflare.com/durable-objects/platform/limits/). Once it is full, writes fail. Nothing prunes old rows.

## Email reports

Optional. The installation can email a weekly report, a daily report and upgrade notices through [Cloudflare Email Service](https://developers.cloudflare.com/email-service/). Nothing is sent until an admin turns it on.

### Turn it on

The setup guide offers this as an optional step, and admins find the same walkthrough under **Settings** > **Installation** > **Email setup**.

1. Pick a subdomain just for these emails, such as `runners.example.com`. Its domain must use [Cloudflare DNS](https://developers.cloudflare.com/email-service/get-started/send-emails/) in the same account as the Worker. The DMARC record then goes on `_dmarc.runners.example.com`, so your main domain's mail policy is untouched.
2. In the Cloudflare dashboard, go to **Compute** > **Email Service** > **Email Sending** and select **Onboard Domain**. Under **Select domain**, choose your domain in **Zone**, type the [subdomain](https://developers.cloudflare.com/email-service/configuration/subdomains/), such as `runners`, in **Subdomain** (blank uses the top level) and select **Continue**.
3. **Verify DNS records** lists the [records](https://developers.cloudflare.com/email-service/configuration/domains/) Cloudflare adds: three `MX` records and an SPF `TXT` record on `cf-bounce.<sending domain>`, a DKIM `TXT` record on `cf-bounce._domainkey.<sending domain>`, and a DMARC `TXT` record on `_dmarc.<sending domain>`. Conflicting records can be removed there. Select **Activate**.

    On a sending domain with no DMARC record, Cloudflare adds one with `p=reject`. [Keep it](https://developers.cloudflare.com/email-service/configuration/domains/) if Email Service is the only sender for that domain. If other services send from it too, change it to `p=none` until their mail passes SPF or DKIM alignment.

4. The domain's **Configuration summary** then shows **Sending status** **Enabled** and **DNS records** **Configured**. This can be immediate; Cloudflare says usually 5 to 15 minutes and up to 24 hours. Under **Email Sending** > **Settings** each record shows **Locked** or **Unlocked**, and both mean it is configured.
5. Save **Email for reports** for yourself, under **Your settings** or in the setup guide. Then enter the domain you onboarded as the **Sending domain**, pick a time zone and choose **Send test email**. Emails always come from `runners@<sending domain>`, named Defective Runners. Email turns on when Cloudflare accepts the test for sending. Changing the sending domain turns it off until another test succeeds.

The Worker already has the [send binding](https://developers.cloudflare.com/email-service/api/send-emails/workers-api/) in `wrangler.jsonc`. Sending to anyone but your account's verified addresses needs the [Workers Paid plan](https://developers.cloudflare.com/email-service/platform/pricing/).

### Who gets what

Each member enters **Email for reports** under **Settings** and confirms it with the link sent to that address, which works for 24 hours. Choosing a different address cancels earlier confirmation links, and unsubscribe links work only while the address they were sent to is the one selected. The field starts with the public email of their GitHub profile, if it has one. Only confirmed addresses of current members receive mail.

| Email          | When                                                                  | Default                                   |
| -------------- | --------------------------------------------------------------------- | ----------------------------------------- |
| Weekly report  | Mondays at 08:00, covering the week before                            | On for the admin who first turns email on |
| Daily report   | Every day at 08:00, covering the day before; skipped with no activity | Off                                       |
| Upgrade notice | When a newer version of the installation is known; admins only        | On                                        |

Times use the sending time zone. A report not sent on its day, for example because email was turned on later that day, is not sent afterwards. A send that Cloudflare refuses is retried twice; one that gets no answer is not repeated, so nothing arrives twice. A report that cannot be prepared is tried again later the same day. All three appear on the **Health** page. Estimated cost in reports is the same [estimate](#cost-estimates) the dashboard shows.

Every report has an unsubscribe link and the [one-click unsubscribe headers](https://developers.cloudflare.com/email-service/reference/headers/). If you [protect the Worker with Cloudflare Access](#cloudflare-access), [make the `email` path public](#let-github-and-email-links-through-first), or recipients are asked to sign in to confirm or unsubscribe and mail providers cannot do either.

# Cloudflare Access

Optional. The dashboard already requires you to sign in. [Cloudflare Access](https://developers.cloudflare.com/workers/configuration/cloudflare-access/) adds a sign-in that Cloudflare checks before a request reaches your Worker. It needs [Zero Trust](https://developers.cloudflare.com/cloudflare-one/setup/) enabled on your account.

## Let GitHub and email links through first

GitHub cannot sign in to Access, so its webhook path must be public. The Worker still verifies the signature on every webhook. If you use [email reports](#email-reports), mail providers and mail apps cannot sign in either, so the confirm and unsubscribe links and the logo in emails must be public too. The Worker accepts those links only with a token it signed.

1. Go to **Zero Trust** > **Access controls** > **Applications** and create a [self-hosted application](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/).
2. Add your Worker’s hostname with the path `github/webhook`. For email reports, add the same hostname again with the path `email`.
3. Give it a policy with the action **Bypass** that includes **Everyone**.

Add every hostname GitHub might use. The app sends webhooks to the hostname you used when you created it. A [path application takes precedence](https://developers.cloudflare.com/workers/configuration/cloudflare-access/#understand-access-hierarchy) over the protection of the whole Worker.

## Protect the Worker

1. In the Cloudflare dashboard, open your Worker and select the **Access** tab.
2. Select **Protect this Worker behind Access**, then **All traffic**.
3. Choose who may sign in, and apply.

This [covers the `workers.dev` hostname and Custom Domains](https://developers.cloudflare.com/workers/configuration/cloudflare-access/#protect-one-worker). You still sign in to the dashboard after Access.

## Live updates

Protecting the whole Worker [refuses WebSocket connections](https://developers.cloudflare.com/workers/configuration/cloudflare-access/#protect-one-worker) with a `403`. The dashboard normally updates over a WebSocket; when that is refused, it refetches once a minute instead.

To keep live updates, skip **Protect this Worker behind Access** and instead create a self-hosted application for the hostname itself, as Cloudflare recommends for WebSockets. That protects only the hostnames you add to it, so add every one that reaches your Worker, or disable the ones you do not use.

When your Access session expires, the dashboard stops updating. Reload the page to sign in again.

## Make the Worker require Access

If Access is later removed, or a hostname is left unprotected, requests reach your Worker without it. To make the Worker refuse them, set these two [secrets](https://developers.cloudflare.com/workers/configuration/secrets/):

| Name                 | Value                                                                                                       |
| -------------------- | ----------------------------------------------------------------------------------------------------------- |
| `ACCESS_TEAM_DOMAIN` | `https://<your-team-name>.cloudflareaccess.com`, with no trailing slash. See **Zero Trust** > **Settings**. |
| `ACCESS_AUD`         | The **Application Audience (AUD) Tag** of the application that protects the dashboard, not the bypass one.  |

```sh
npx wrangler secret put ACCESS_TEAM_DOMAIN --name cloudflare-actions-runner
npx wrangler secret put ACCESS_AUD --name cloudflare-actions-runner
```

Find the tag under **Zero Trust** > **Access controls** > **Applications**, in the application’s **Additional settings**. Use secrets rather than plain variables: a deploy [replaces variables set in the dashboard](https://developers.cloudflare.com/workers/wrangler/configuration/#source-of-truth), which would silently turn this off.

With both set, the Worker answers `403` to everything except GitHub’s `POST /github/webhook`, the signed `/email/verify` and `/email/unsubscribe` links and the email logo at `/email/mark.png`, unless the request carries a valid [Access token](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/) for that application. Every hostname you use must belong to the same application. Static files such as scripts and images [run through the Worker](https://developers.cloudflare.com/workers/static-assets/binding/#run_worker_first) first, so the same check covers them.

Set both values or neither. With only one of them set, the Worker answers `403` to everything except those public paths.

If you are locked out, delete both secrets.

# Runner version

Each runner image is pinned to one [actions/runner release](https://github.com/actions/runner/releases). GitHub’s just-in-time runners do not update themselves, and GitHub [stops giving jobs](https://docs.github.com/en/actions/reference/runners/self-hosted-runners#runner-software-updates-on-self-hosted-runners) to a runner 63 days after a newer release. From 14 days before then, each new container downloads the latest release from GitHub, checks its SHA-256 and runs that instead. The download and unpacking get 30% of the unclaimed timeout, 90 seconds by default; if they fail or run out, the built-in runner starts and **Health** says so. A downloaded runner lives in `/home/runner/latest`, with its `_work` and `_diag` directories linked to the usual ones in `/home/runner`. The download is about 220 MB and adds startup time, most on the smallest machine types. **Health** shows the version new runners use. [Updating](#updating) the installation builds the newer runner into the image and ends the download.

# Updating

The installation checks once a day for a newer [release](https://github.com/DefectiveCode/cloudflare-actions-runner/releases) and shows admins **Update available** on the dashboard. Nothing updates itself.

To update, bring the release into your copy of the repository:

- If your copy is a fork, open it on GitHub and choose [**Sync fork**](https://docs.github.com/en/pull-requests/how-tos/work-with-forks/syncing-a-fork).
- The Deploy button makes a clone, not a fork, so pull [the source repository](https://github.com/DefectiveCode/cloudflare-actions-runner) into it and push.

Cloudflare then [builds and deploys on push](https://developers.cloudflare.com/workers/ci-cd/builds/). Keep any names you changed in `wrangler.jsonc`. For a few seconds after a deploy the dashboard may show **Updating…** while Cloudflare moves to the new code.

# Uninstalling

Open the account menu and choose **Uninstall**, then type `uninstall` to confirm. This cannot be undone. The installation:

1. Stops starting new runners.
2. Stops every runner container. Jobs that are still running fail.
3. Removes runner registrations still listed on GitHub.
4. [Uninstalls the GitHub App](https://docs.github.com/en/rest/apps/apps#delete-an-installation-for-the-authenticated-app) from your account or organization.
5. Erases everything it stored, including job history and every account, and signs everyone out.

If a step fails, your stored data is kept and no new runners start. Wait a few minutes and choose **Uninstall** again.

A runner that GitHub registered but whose ID the installation never stored, for example when GitHub’s reply was lost, cannot be removed by uninstalling. GitHub [removes such runners itself](https://docs.github.com/en/actions/how-tos/manage-runners/self-hosted-runners/remove-runners): an ephemeral runner that has not connected for more than 1 day is removed automatically.

Uninstall before you delete the app or the Worker by hand.

## Finish by hand

The uninstall page shows these steps before you confirm and again afterwards. The second time cannot be reopened, so keep it open until you finish.

1. **Delete the Worker.** In your copy of the repository, run [`wrangler delete`](https://developers.cloudflare.com/workers/wrangler/commands/workers/#delete), which reads the Worker’s name from `wrangler.jsonc`:

    ```sh
    npx wrangler delete
    ```

    When it offers to delete the Worker’s container applications too, answer yes. If you delete the Worker in the dashboard under **Workers & Pages** instead, its container application stays behind and keeps its configuration. Delete it with [`wrangler containers`](https://developers.cloudflare.com/workers/wrangler/commands/containers/):

    ```sh
    npx wrangler containers list
    npx wrangler containers delete <CONTAINER_ID>
    ```

2. **Delete the container images** that belong to this installation:

    ```sh
    npx wrangler containers images list
    npx wrangler containers images delete <IMAGE>:<TAG>
    ```

3. **Delete the GitHub App**, which cannot delete itself. Open `https://github.com/organizations/<organization>/settings/apps/<app-name>`, or `https://github.com/settings/apps/<app-name>` for a personal account, choose **Advanced**, then [**Delete GitHub App**](https://docs.github.com/en/apps/maintaining-github-apps/deleting-a-github-app).
4. **Delete your copy of the repository** if you no longer want it.

If you set up Cloudflare Access, delete its applications too.

# Troubleshooting

## Runner problems

The dashboard lists runners that failed for reasons other than your workflow.

| Problem                              | What happened                                                                       | What to check                                                                                                                           |
| ------------------------------------ | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Failed to start                      | Cloudflare did not bring the container up, so no runner took a job.                 | Your account’s [container limits](https://developers.cloudflare.com/containers/platform/limits/#account-limits), and the instance type. |
| Never claimed                        | The runner started but GitHub gave it no job before the unclaimed timeout.          | Whether the job was canceled or taken by another runner. Raise the unclaimed timeout if startup is slow.                                |
| Hit time limit                       | The runner reached its maximum lifetime while its job was still running.            | Raise the maximum lifetime, or use a larger instance type.                                                                              |
| Runner lost                          | The container stopped or stopped responding while its job was running.              | Memory and disk use. Try a larger instance type.                                                                                        |
| Stopped: job didn’t match its runner | GitHub gave the runner a job from another run or a blocked fork, so it was stopped. | Which workflow named another run’s label. On public repositories, require approval for outside contributors.                            |

Choose a problem to see the runner’s own output. Each container sends the last 16 KB it wrote to your Worker every 30 seconds and once more when it stops by itself, through an address [intercepted inside Cloudflare](https://developers.cloudflare.com/containers/configuration/outbound-traffic/). A container that never started, or that Cloudflare killed before its first report, leaves none. Anything running in the job can write to this output, so read it as the job’s own. It is kept with the launch and dropped for runners that finished their job.

A runner that fails to start or is never claimed is retried with a growing delay. After more failures than your retry limit, that label is paused and probed with one runner every five minutes until one succeeds or you save the limits.

## A job stays queued

- The `runs-on` line must match [Machine types](#machine-types) exactly, as the only label.
- The app must be installed on the repository.
- All concurrent slots may be in use.
- The job may come from a forked pull request, or the monthly spending cap may be reached. The dashboard says so.
- Every five minutes the app asks GitHub to redeliver webhooks that failed, going back up to three days.
- Check the Worker’s logs for errors from GitHub or Cloudflare.
- In your app’s settings on GitHub, **Advanced** lists recent webhook deliveries. A `403` or a redirect there means Access is blocking GitHub: check the [bypass application](#cloudflare-access).

## The dashboard answers 403

The response says which case it is: only one of `ACCESS_AUD` and `ACCESS_TEAM_DOMAIN` is set, or the request had no valid Access token. Check that the hostname is protected by the application whose tag you used, and that `ACCESS_TEAM_DOMAIN` is exact. The Worker’s logs name the reason when a token is refused.
