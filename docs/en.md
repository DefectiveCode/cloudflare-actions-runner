# Introduction

Defective Runners runs GitHub Actions jobs in your Cloudflare account. Each job gets a fresh Linux x64 machine on [Cloudflare Containers](https://developers.cloudflare.com/containers/). When the job finishes, the machine shuts down. There’s no server to keep running.

Choose which jobs to run on Cloudflare by changing `runs-on` in your workflow. For example, give your test suite 1 vCPU and 6 GiB of memory:

```yaml
runs-on: cloudflare=${{ github.run_id }}/runner=standard-2
```

You can follow the run in GitHub or open the Defective Runners dashboard to see what’s running, what’s waiting and the estimated cost of each job.

# Requirements

- A Cloudflare account on the [Workers Paid plan](https://developers.cloudflare.com/workers/platform/pricing/). Cloudflare bills you for [container usage](https://developers.cloudflare.com/containers/platform/pricing/).
- A GitHub or GitLab account to hold your copy of Defective Runners if you use the Deploy button.
- Permission to create and install a GitHub App. Choose a GitHub organization if you want teammates to sign in. With a [private app](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/making-a-github-app-public-or-private) on a personal account, only the owner can sign in.

# Installation

## Deploy

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/DefectiveCode/cloudflare-actions-runner)

Connect your GitHub or GitLab account and choose where to save your copy of Defective Runners. Cloudflare [creates a repository](https://developers.cloudflare.com/workers/platform/deploy-buttons/) and deploys the app as a Worker. Keep the repository for [updates](#updating).

When the deployment finishes, open the Worker’s URL. This is where you’ll sign in to your dashboard.

To deploy from your computer instead, install [Bun](https://bun.sh/), Node.js and Docker. In your copy of the [repository](https://github.com/DefectiveCode/cloudflare-actions-runner), run:

```sh
bun install --frozen-lockfile
bun run deploy
```

## Claim the installation

Claim your installation as soon as you open it. You’ll need access to the Worker’s logs to prove you own the Cloudflare account.

1. Choose **Open Worker logs**. If you renamed the Worker, open its logs from **Workers & Pages** in Cloudflare instead. Copy the code from the newest line starting with `Setup code:`. If you can’t find it, choose **Write a new code to the logs**.
2. Paste it into **Setup code** and choose **Continue**. Codes expire after 24 hours. Once you enter one, you have up to 30 minutes to claim the installation.
3. Choose **Personal account** or **Organization**. For an organization, enter its GitHub username and check the name and picture. Pick an app name that’s available on GitHub and choose **Create GitHub App**.
4. Choose **Sign in with GitHub** in the same browser. The first account to sign in becomes the admin.

**Locked out?** If no admin can sign in, set the Worker variable `RESET_OWNER` to `true` and redeploy. This removes **all accounts, sessions and invitations** but keeps your GitHub App and run history. Reopen the Worker’s URL, get a new code and sign in. If you deleted the app on GitHub, create it again when prompted. Remove `RESET_OWNER` right away or the next deployment will reset the accounts again.

## Connect GitHub

The **Setup guide** checks the private GitHub App you just created. You don’t need a personal access token or a separate webhook.

| GitHub permission or event           | Why it’s needed                                                                        |
| ------------------------------------ | -------------------------------------------------------------------------------------- |
| Administration (write)               | Register a runner for a job in your repository.                                        |
| Actions (write)                      | Follow jobs and start the demo workflow.                                               |
| Contents (read)                      | Read workflow files to show how jobs depend on each other.                             |
| Checks (write)                       | Report runner problems on the commit in GitHub.                                        |
| Metadata (read)                      | List the repositories you selected.                                                    |
| Members (organization, read)         | Check membership if you allow [sign-in without an invite](#sign-in-without-an-invite). |
| Workflow job and Workflow run events | Start runners and show the branch, commit and pull request for each run.               |

If a permission is missing, follow the link to **Permissions & events** on GitHub. Make the changes shown in the guide and choose **Save changes**, then **Accept new permissions** for the installation. If GitHub already shows a pending request, just accept it.

## Choose repositories

Choose **Install on GitHub** and select the repositories that can use your runners. Include the repository with the [demo workflow](#run-a-test) if you want to try it during setup.

Check the list when you return, then choose **Continue**. To add or remove repositories later, open the **Setup guide** and choose **Change on GitHub**.

## Set runner limits

Start with the defaults if you want to run two jobs at a time. Admins can change these later under **Settings → Limits**.

| Limit              | Default | Minimum | When to change it                                                                          |
| ------------------ | ------- | ------- | ------------------------------------------------------------------------------------------ |
| Concurrent runners | 2       | 1       | Increase it if jobs often wait for another job to finish.                                  |
| Unclaimed timeout  | 5 min   | 1 min   | Allow more time if GitHub is slow to assign a job. This can’t exceed the maximum lifetime. |
| Maximum lifetime   | 60 min  | 1 min   | Allow time for startup and the entire job. A job still running at the limit fails.         |
| Retries            | 3       | 0       | Choose how often to replace a runner that fails before it picks up a job.                  |

Your [Cloudflare account limits](https://developers.cloudflare.com/containers/platform/limits/#account-limits) and [GitHub Actions limits](https://docs.github.com/en/actions/reference/limits) still apply.

**Monthly spending cap (USD)** is blank by default. If you set a cap, the dashboard warns you when this month’s [estimated cost](#cost-estimates) reaches 80% of the cap. At 100%, new jobs wait until you raise the cap or the next month starts at midnight UTC. Running jobs finish, so your total can exceed the cap.

Leave **Allow runs from forked pull requests** off unless you trust the code you’ll run. By default, the dashboard marks these jobs as blocked. GitHub can leave them queued for [up to 24 hours](https://docs.github.com/en/actions/reference/runners/self-hosted-runners).

GitHub [advises against self-hosted runners on public repositories](https://docs.github.com/en/actions/reference/security/secure-use). If you use one, also [require approval for all outside contributors](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository#controlling-changes-from-forks-to-workflows-in-public-repositories) under **Settings → Actions → General** on GitHub. A fork can request the same label as another run.

Choose **Save and continue**. You can [invite your team](#team) and [set up email reports](#email-reports) now or skip both steps.

## Run a test

Under **Run a test**, choose **Run the demo**. It runs two short jobs on `basic` machines. When you see **Installation verified**, choose **Go to dashboard**.

If the demo is missing, copy [`.github/workflows/defective-runners-demo.yml`](https://github.com/DefectiveCode/cloudflare-actions-runner/blob/main/.github/workflows/defective-runners-demo.yml) to the same path on the default branch of a repository the app can access, or sync your fork.

To try your own workflow instead, save this as `.github/workflows/test-runners.yml` on the default branch. On GitHub, open **Actions → Test Defective Runners → Run workflow**.

```yaml
name: Test Defective Runners
on: workflow_dispatch

jobs:
    test:
        runs-on: cloudflare=${{ github.run_id }}/runner=standard-2
        steps:
            - run: echo "Running on Cloudflare"
```

# Usage

## Machine types

Choose a size for each job in **Workflow builder**, or copy a line from the table. Keep `${{ github.run_id }}` as written. GitHub fills it in for each run. Use the line as the job’s only `runs-on` label.

| Instance type | vCPU | Memory  | Disk  | Up to, per hour | Line                                                         |
| ------------- | ---- | ------- | ----- | --------------- | ------------------------------------------------------------ |
| `lite`        | 1/16 | 256 MiB | 2 GB  | under $0.01     | `runs-on: cloudflare=${{ github.run_id }}/runner=lite`       |
| `basic`       | 1/4  | 1 GiB   | 4 GB  | $0.03           | `runs-on: cloudflare=${{ github.run_id }}/runner=basic`      |
| `standard-1`  | 1/2  | 4 GiB   | 8 GB  | $0.07           | `runs-on: cloudflare=${{ github.run_id }}/runner=standard-1` |
| `standard-2`  | 1    | 6 GiB   | 12 GB | $0.13           | `runs-on: cloudflare=${{ github.run_id }}/runner=standard-2` |
| `standard-3`  | 2    | 8 GiB   | 16 GB | $0.22           | `runs-on: cloudflare=${{ github.run_id }}/runner=standard-3` |
| `standard-4`  | 4    | 12 GiB  | 20 GB | $0.40           | `runs-on: cloudflare=${{ github.run_id }}/runner=standard-4` |

Use the smaller [machine types](https://developers.cloudflare.com/containers/platform/limits/#instance-types) for light jobs. Leave enough disk space for the runner itself, your dependencies and anything the job builds.

### Custom sizes

To choose CPU, memory and disk separately, replace `runner=` with all three sizes. This gives you 2 vCPUs, 8 GiB of memory and 16 GB of disk:

```yaml
runs-on: cloudflare=${{ github.run_id }}/cpu=2/ram=8/disk=16
```

| Key    | Unit | Minimum        |
| ------ | ---- | -------------- |
| `cpu`  | vCPU | 0.0625 (1/16)  |
| `ram`  | GiB  | 0.25 (256 MiB) |
| `disk` | GB   | 2              |

You can use decimals such as `cpu=0.5` and put the three settings in any order. A missing or unknown key, a value below the minimum or an extra `runner=` leaves the job queued. Exceeding your [Cloudflare limits](https://developers.cloudflare.com/containers/platform/limits/#account-limits) gives you **Failed to start**.

## What happens to a job

When a slot opens up, Defective Runners starts a machine for the waiting job. If you’re switching from `ubuntu-latest`, use setup actions or a job container to install the tools you need. The [GitHub runner image](https://github.com/actions/runner/pkgs/container/actions-runner) comes with fewer tools.

The disk goes away when the job finishes. Save build output as an artifact if you need it in another job.

The **Defective Runners** check on a commit tells you whether the runners did their part. If the check passes but the workflow fails, open the failed job to see which step went wrong.

## Docker

You can run Docker commands in your steps, start a database with [`services:`](https://docs.github.com/en/actions/tutorials/use-containerized-services/use-docker-service-containers) or run the whole job in a [`container:`](https://docs.github.com/en/actions/how-tos/write-workflows/choose-where-workflows-run/run-jobs-in-a-container). For a database, start with `standard-1` or larger so there’s enough memory for both the service and the job.

## Cost estimates

The dashboard and reports estimate what each machine costs from startup to shutdown at [Cloudflare’s list prices](https://developers.cloudflare.com/containers/platform/pricing/), assuming full CPU use. For example, at $0.13 an hour, ten minutes on `standard-2` costs about two cents.

Your bill depends on actual usage and included allowances. Estimates exclude the plan fee, Workers, Durable Objects, logs and outbound traffic.

## Team

In **Settings → Team**, invite people by GitHub username. Use the same dashboard address you used to create the GitHub App when you sign in. Only members of the [organization that owns the private app](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/making-a-github-app-public-or-private) can authorize it.

- **Viewer** can follow runs, inspect jobs, logs and artifacts, see estimated costs and use **Workflow builder**.
- **Admin** can also change limits, manage access, configure GitHub and uninstall Defective Runners.

Removing someone signs them out on every device. Make another person an admin before you remove or demote the last admin.

### Sign in without an invite

To let everyone in your GitHub organization sign in, turn on **Sign in without an invite** under **Settings → Team**. If the app needs **Members** read access, follow the steps shown there. Personal accounts don’t have this option.

Leave the role set to **Viewer** unless you want everyone who joins this way to have admin access. Both public and private members qualify. Outside collaborators don’t.

Defective Runners checks these members at sign-in and daily. If GitHub can’t confirm membership, sign-in fails. If someone leaves the organization, they lose access. Review people you invited separately, since these checks don’t cover them. If the last admin loses access, [recover the installation](#claim-the-installation).

## Stored history

Defective Runners keeps your run and job history until you uninstall it. Cloudflare [limits storage to 10 GB](https://developers.cloudflare.com/durable-objects/platform/limits/). Once it’s full, the installation can’t save new activity.

## Email reports

Get a daily or weekly summary of runner activity and [estimated costs](#cost-estimates). Admins can also get notified when there’s a new release. Email is off until an admin sets up [Cloudflare Email Service](https://developers.cloudflare.com/email-service/).

### Turn it on

Open **Settings → Installation → Email setup** or follow the **Email reports** step during setup.

1. Choose a [subdomain](https://developers.cloudflare.com/email-service/configuration/subdomains/) just for reports, such as `runners.example.com`. The domain must use [Cloudflare DNS](https://developers.cloudflare.com/email-service/get-started/send-emails/) in the same account as the Worker.
2. In Cloudflare, open **Compute → Email Service → Email Sending → Onboard Domain**. Select your domain under **Zone**, enter `runners` under **Subdomain** and choose **Continue**.
3. Review the [DNS records](https://developers.cloudflare.com/email-service/configuration/domains/) and choose **Activate**. Cloudflare can add a DMARC policy of `p=reject`. If other services send from the same subdomain, check that their mail passes SPF or DKIM alignment before you use that policy.
4. Wait for **Sending status: Enabled** and **DNS records: Configured**. This can take up to 24 hours.
5. Save your **Email for reports** under **Settings → Your settings** or in the setup guide.
6. Back in **Email setup**, enter the full subdomain as **Sending domain**, choose a time zone and select **Save sender**, then **Send test email**.

Email turns on when Cloudflare accepts the test. With the example above, reports come from `runners@runners.example.com`. If you change the domain, send another successful test to turn email back on.

### Who gets what

Each member chooses **Email for reports** under **Settings → Your settings** and confirms the address using the link in their inbox. The link expires after 24 hours. Changing the address invalidates the old link.

| Email          | When it arrives                                      | Default                            |
| -------------- | ---------------------------------------------------- | ---------------------------------- |
| Weekly report  | Monday at 08:00 for the previous week                | On for the admin who sets up email |
| Daily report   | At 08:00 if there was activity the day before        | Off                                |
| Upgrade notice | When a new version of Defective Runners is available | On for admins                      |

Reports use the time zone you chose during setup. Missed reports aren’t sent the next day. Admins can check delivery under **Settings → System health**.

Use the unsubscribe link in a report to stop receiving it. If you use Cloudflare Access, [allow email links through](#let-github-and-email-links-through-first) so confirmation and unsubscribe links work.

# Cloudflare Access

The dashboard already requires GitHub sign-in. If you also want to restrict who can reach it, enable [Zero Trust](https://developers.cloudflare.com/cloudflare-one/setup/) and set up [Cloudflare Access](https://developers.cloudflare.com/workers/configuration/cloudflare-access/).

## Let GitHub and email links through first

GitHub can’t sign in to Access to tell Defective Runners a job is waiting. Allow the webhook through before you protect the dashboard.

1. In **Zero Trust → Access controls → Applications**, create a [self-hosted application](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/).
2. Add the hostname you used to create the GitHub App with the path `github/webhook`. If you use email reports, add the same hostname again with the path `email`.
3. Add a **Bypass** policy that includes **Everyone**.

Repeat for any other hostname you use for these paths. [These exceptions take priority](https://developers.cloudflare.com/workers/configuration/cloudflare-access/#understand-access-hierarchy) over the rule for the whole Worker. Defective Runners still checks GitHub’s signature and the confirmation and unsubscribe links.

## Protect the Worker

Open your Worker’s **Access** tab in Cloudflare. Choose **Protect this Worker behind Access → All traffic**, select who can sign in and apply the change.

This [covers both the `workers.dev` address and custom domains](https://developers.cloudflare.com/workers/configuration/cloudflare-access/#protect-one-worker). After you pass Access, sign in with GitHub as usual.

## Live updates

With [protection for the whole Worker](https://developers.cloudflare.com/workers/configuration/cloudflare-access/#protect-one-worker), the dashboard refreshes once a minute. For live job updates, use a self-hosted Access application for the dashboard hostname instead. Add every hostname that reaches your Worker or disable the ones you don’t use.

If updates stop when your Access session expires, reload the page and sign in again.

## Make the Worker require Access

To block requests even if someone removes the Access policy or misses a hostname, add both of these [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/). Use secrets because a deployment can [overwrite dashboard variables](https://developers.cloudflare.com/workers/wrangler/configuration/#source-of-truth).

| Name                 | Value                                                                                                                           |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `ACCESS_TEAM_DOMAIN` | `https://<your-team-name>.cloudflareaccess.com` without a trailing slash. Find your team name in **Zero Trust → Settings**.     |
| `ACCESS_AUD`         | The **Application Audience (AUD) Tag** under **Additional settings** for the dashboard application, not the bypass application. |

Put every dashboard hostname in that same application. Setting only one secret blocks dashboard access. To undo this requirement, remove both secrets.

# Runner version

**Runner version** in **Settings → System health** refers to the GitHub software that runs your jobs. The **Update available** banner at the top of the dashboard refers to Defective Runners itself.

[GitHub stops assigning jobs to older runners](https://docs.github.com/en/actions/reference/runners/self-hosted-runners#runner-software-updates-on-self-hosted-runners). Check the status next to **Runner version** to see what to do:

| Status               | What to do                                                                                                                  |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Up to date           | Nothing. Your jobs can use the included runner.                                                                             |
| Update available     | Plan an [update](#updating) before the date shown. Your current runner still works.                                         |
| Downloading at start | Each new machine downloads a newer runner before it starts your job. Update to a release that includes it to skip the wait. |
| Download failed      | The last machine fell back to the included runner. Update soon, since GitHub may stop giving it jobs.                       |
| No longer supported  | Update now. Jobs can stay queued until you have a supported runner.                                                         |

The download lasts for one job. Even if you see a newer version number, **Downloading at start** means the next job still needs to download it.

# Updating

Update your existing installation in place. Keep the same Worker and container names in `wrangler.jsonc` so you deploy to the right installation. You keep your GitHub App, repository choices, team, settings and run history.

Defective Runners checks for [new releases](https://github.com/DefectiveCode/cloudflare-actions-runner/releases) daily. When an admin sees **Update available** on the dashboard, choose **Release notes** to see what changed. If you see **Open your repository**, it takes you to the copy you deployed.

**If you used Deploy to Cloudflare**, you have a separate copy of the project:

1. Download **Source code (zip)** from the release and unpack it.
2. In a local checkout of your repository, replace the project files with the contents of the unpacked folder. Keep your `.git` directory and your own workflows. The only file you need from `.github` for the demo is `workflows/defective-runners-demo.yml`.
3. Review the changes and keep your custom settings. Commit and push to the branch Cloudflare builds from.

**If you forked the project on GitHub**, choose [**Sync fork**](https://docs.github.com/en/pull-requests/how-tos/work-with-forks/syncing-a-fork) to get the latest changes from the default branch. If there’s a conflict, resolve it without discarding your custom settings. For a specific release, follow steps 1–3 above using that release’s zip file instead.

Wait for [Cloudflare’s deployment](https://developers.cloudflare.com/workers/ci-cd/builds/) to succeed. If you deploy from your computer, run the [deployment commands](#deploy) again from the updated copy.

Reload the dashboard. The notice for that release should be gone. If you see **GitHub App needs more access**, [approve the new permissions](#connect-github) on your existing app. Commit checks or the demo may not work until you do.

Open **Setup guide → Test run → Run the demo again** and check that both jobs pass. If you updated because of a [runner warning](#runner-version), check **Settings → System health** to confirm the new release includes a supported runner.

# Uninstalling

Let active jobs finish first. Uninstalling stops running jobs and permanently erases your accounts and history.

Before you delete the Worker or GitHub App, open the account menu, choose **Uninstall** and type `uninstall` to confirm. Defective Runners stops launching jobs, removes its runners from GitHub, uninstalls the app from your account and signs everyone out.

If a step fails, your data stays in place and new jobs wait. Try **Uninstall** again in a few minutes. GitHub [automatically removes disconnected temporary runners](https://docs.github.com/en/actions/how-tos/manage-runners/self-hosted-runners/remove-runners) after a day.

## Finish by hand

Keep the confirmation page open. You can’t reopen it after uninstalling. Choose **Dashboard** for links or **CLI** for commands.

1. In Cloudflare, open **Workers & Pages**, select this Worker and choose **Delete** in its settings.
2. Check **Containers**. If the container application is still there, use the **CLI** instructions to delete it. Delete only the container images for this installation.
3. Check **Durable Objects** to make sure the Worker’s storage is gone.
4. In your GitHub App’s settings, choose **Advanced → [Delete GitHub App](https://docs.github.com/en/apps/maintaining-github-apps/deleting-a-github-app)**. Uninstalling the app doesn’t delete its registration.
5. Remove any Access applications you created for this installation. Delete your copy of the repository if you no longer need it.

# Troubleshooting

## Runner problems

Choose a problem on the dashboard to see the runner’s last output. If the machine never started or stopped too quickly, there may be no output.

| Problem                              | What to try                                                                                                                            |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| Failed to start                      | Check the machine size against your [Cloudflare limits](https://developers.cloudflare.com/containers/platform/limits/#account-limits). |
| Never claimed                        | Check whether the job was canceled or another runner took it. If startup was slow, increase **Unclaimed timeout**.                     |
| Hit time limit                       | Increase **Maximum lifetime** to cover startup and the whole job, or try a faster machine.                                             |
| Runner lost                          | Check memory and disk usage. Try a larger machine if the job ran out of either.                                                        |
| Stopped: job didn’t match its runner | Check for a workflow using another run’s label or a blocked fork. Require approval for outside contributors.                           |

If you see **Paused after repeated runner failures**, Defective Runners tries one runner for that label every five minutes. Saving [runner limits](#set-runner-limits) clears the pause.

## A job stays queued

If the job **appears on the dashboard**, check for a blocked fork, a spending cap or other jobs using all the slots. Check [runner problems](#runner-problems) and [Runner version](#runner-version) next.

**No longer retried** means GitHub left too many runners unclaimed for this job. Once you’ve fixed the cause, cancel the run and start it again on GitHub.

If the job **appears only on GitHub**:

1. Copy the `runs-on` line from [Machine types](#machine-types) and remove any extra labels.
2. Check that the [GitHub App has access](#choose-repositories) to the repository.
3. In the app’s **Advanced** settings on GitHub, check recent webhook deliveries. A `403` or redirect can mean [Cloudflare Access is blocking GitHub](#let-github-and-email-links-through-first). Check the Worker’s logs for other errors.

Defective Runners checks for failed webhook deliveries every five minutes and requests redelivery for up to three days.

## The dashboard answers 403

Check that you set [both Access secrets](#make-the-worker-require-access), that the team domain has no trailing slash and that the audience tag belongs to the application protecting the address you opened. The Worker’s logs tell you why it refused the request. If you’re locked out, remove both secrets.
