# Cloudflare Actions Runner

Each queued job gets its own just-in-time runner in a Cloudflare Container, built from GitHub’s [official runner](https://github.com/actions/runner/releases/tag/v2.338.2) image. The runner takes one job and is removed.

## Connect GitHub

Claim the installation, then follow the setup guide at `/setup`.

1. **Connect GitHub.** Enter the organization that will own the app and a name that is unused on GitHub. GitHub creates a private app from a [manifest](https://docs.github.com/en/apps/sharing-github-apps/registering-a-github-app-from-a-manifest), and its private key and webhook secret are stored in your Worker’s Durable Object. No repository webhook or token is needed.
2. **Choose repositories.** Install the app on the repositories that may use these runners.
3. **Runner limits.** Save the concurrent, timeout and retry limits. They have minimums only: running containers also count toward your Cloudflare account’s [container limits](https://developers.cloudflare.com/containers/platform/limits/#account-limits), and GitHub applies its own [Actions limits](https://docs.github.com/en/actions/reference/limits) to jobs.
4. **Run a test.** Add a line from [Machine types](#machine-types) to a job and run it. The installation is verified once a job succeeds, its container stops and GitHub no longer lists the runner.

## Machine types

The label is `cloudflare=<run_id>/runner=<instance>`, where `<instance>` is one of Cloudflare’s named [instance types](https://developers.cloudflare.com/containers/platform/limits/#instance-types). Jobs with any other `runner=` value are ignored.

| Instance type | vCPU | Memory  | Disk  | Line                                                         |
| ------------- | ---- | ------- | ----- | ------------------------------------------------------------ |
| `lite`        | 1/16 | 256 MiB | 2 GB  | `runs-on: cloudflare=${{ github.run_id }}/runner=lite`       |
| `basic`       | 1/4  | 1 GiB   | 4 GB  | `runs-on: cloudflare=${{ github.run_id }}/runner=basic`      |
| `standard-1`  | 1/2  | 4 GiB   | 8 GB  | `runs-on: cloudflare=${{ github.run_id }}/runner=standard-1` |
| `standard-2`  | 1    | 6 GiB   | 12 GB | `runs-on: cloudflare=${{ github.run_id }}/runner=standard-2` |
| `standard-3`  | 2    | 8 GiB   | 16 GB | `runs-on: cloudflare=${{ github.run_id }}/runner=standard-3` |
| `standard-4`  | 4    | 12 GiB  | 20 GB | `runs-on: cloudflare=${{ github.run_id }}/runner=standard-4` |

The runner image must fit on the instance’s disk along with everything the job writes, so the smaller types suit only very light jobs.

## Docker

Each runner starts a Docker daemon before it takes its job, so [`services:`](https://docs.github.com/en/actions/tutorials/use-containerized-services/use-docker-service-containers), [`container:`](https://docs.github.com/en/actions/how-tos/write-workflows/choose-where-workflows-run/run-jobs-in-a-container) and steps that run Docker work. A runner whose daemon exits during startup stops without taking a job. A database service needs `standard-1` or larger in practice, because of memory.

The dashboard estimates cost from the instance’s vCPU, memory and disk at Cloudflare’s [list prices](https://developers.cloudflare.com/containers/platform/pricing/) as of 2026-11-13, assuming full CPU: $0.000020 per vCPU-second, $0.0000025 per GiB-second of memory and $0.00000007 per GB-second of disk.

The app asks for Administration (write) to register runners, and Actions and Metadata (read) to follow jobs.
