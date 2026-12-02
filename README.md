<p align="center">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://defectivecode.com/logos/logo-animated-dark.png">
      <img width="450" alt="Defective Code Logo" src="https://defectivecode.com/logos/logo-animated-light.png">
    </picture>
</p>

# Cloudflare Actions Runner

Cloudflare Actions Runner runs GitHub Actions jobs on Linux x64 Cloudflare Containers using GitHub’s official runner image. Jobs can use `services:`, `container:` and Docker steps; a database service needs `standard-1` or larger in practice, because of memory.

Read the [project guide](docs/en.md) to connect GitHub and run a job.

## Development

Use Bun 1.4.5 to install dependencies and run the checks locally:

```sh
bun install --frozen-lockfile
bun test
bun run typecheck
bun --bun run format:check
bun --bun run package:check
```

Run `bun --bun run format` to apply formatting.

## Worker and dashboard

One TanStack Start Worker in `app/` serves the dashboard and the runners. `app/server.ts` handles the GitHub webhook and the GitHub App redirects before Start. Signed `workflow_run` deliveries and `workflow_job` deliveries labelled `cloudflare=<run_id>/runner=<instance>` ([machine types](docs/en.md#machine-types)) are stored once per delivery ID (IDs are kept for at least seven days); The dashboard requires an owner sign-in, shows the recorded jobs, runners, history and search, and updates open tabs over a WebSocket; runner limits are saved in the installation.

The coordinator keeps jobs, runs and launches indefinitely. They share one SQLite-backed Durable Object, which is [limited to 10 GB](https://developers.cloudflare.com/durable-objects/platform/limits/); once full, writes fail and nothing prunes old rows.

Queued jobs are admitted up to the concurrent limit, one `Runner` container per launch. Nothing is launched until the GitHub App is created and installed. Once connected, one coordinator alarm stops runners that are unclaimed or past their lifetime, backs off a label whose launches fail, pauses it to one probe launch once the retry limit is passed and runs a five-minute backfill.

Concurrency is bounded by your concurrent setting and by your Cloudflare account’s [container limits](https://developers.cloudflare.com/containers/platform/limits/#account-limits); neither the app nor `wrangler.jsonc` adds a maximum. The runner uses the [`durable_object` scheduling policy](https://developers.cloudflare.com/containers/configuration/scheduling-policy/) (public beta), which has no `max_instances`, so the coordinator enforces your setting. A runner Cloudflare cannot start is recorded as a failed start and retried with backoff.

```sh
bun run dev
bun run build
bun run preview
bun run deploy
```

`dev` and `preview` run the Worker locally (`preview` on `http://127.0.0.1:48174`) and need Docker for the runner container and Node.js, because the Cloudflare Vite plugin does not run under the Bun runtime. `build` writes `dist/`, type-checks and regenerates `app/routeTree.gen.ts`; commit it when routes change. `deploy` builds and publishes the Worker.

## Claim and sign-in

A new installation has no password. Open its URL, copy the newest line starting with `Setup code:` from the Worker's logs (or the `dev` terminal), and choose a password of at least 12 characters. A code is logged when it is issued, not on every visit; **Write a new code to the logs** on the claim screen logs another one without cancelling earlier codes. It expires after 24 hours; claiming invalidates every code.

To recover a lost password, set the Worker variable `RESET_OWNER=true` and redeploy. The owner and all sessions are cleared once per deployed version and a new setup code is logged. Remove the variable after claiming; otherwise the next deploy resets the owner again.

## Community support

Ask GitHub Actions questions on [Stack Overflow](https://stackoverflow.com/questions/tagged/github-actions).
To report a bug or suggest a feature, [open an issue](https://github.com/DefectiveCode/cloudflare-actions-runner/issues/new/choose).
For security vulnerabilities, follow the private reporting instructions in [SECURITY.md](SECURITY.md).

## License

The MIT License (MIT). Please see [License File](LICENSE.md) for more information.
