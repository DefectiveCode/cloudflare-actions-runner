<p align="center">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://defectivecode.com/logos/logo-animated-dark.png">
      <img width="450" alt="Defective Code Logo" src="https://defectivecode.com/logos/logo-animated-light.png">
    </picture>
</p>

# Cloudflare Actions Runner

Cloudflare Actions Runner runs a one-job proof on a Linux x64 Cloudflare Container using GitHub’s official runner image.

Read the [project guide](docs/en.md) to run the proof and verify shutdown.

## Development

Use Bun 1.4.5 to install dependencies and check the fixture locally:

```sh
bun install --frozen-lockfile
bun test
bun run typecheck
bun --bun run format:check
bun --bun run package:check
```

Run `bun --bun run format` to apply formatting.

## Worker and dashboard

One TanStack Start Worker in `app/` serves the dashboard and the runner proof. `app/server.ts` handles the GitHub webhook and `/status` before Start. Signed `workflow_run` deliveries and `workflow_job` deliveries labelled `cloudflare=<run_id>/runner=2cpu-linux-x64` are stored once per delivery ID (IDs are kept for at least seven days); the dashboard does not show them yet. The dashboard requires an owner sign-in and displays illustrative mock data; runner limits are saved in the installation.

The coordinator keeps jobs, runs and launches indefinitely and can report a dashboard snapshot and search over them. They share one SQLite-backed Durable Object, which is [limited to 10 GB](https://developers.cloudflare.com/durable-objects/platform/limits/); once full, writes fail and nothing prunes old rows.

Queued jobs are admitted up to the concurrent limit, one `RunnerContainer` per launch. Launching needs a GitHub App, which cannot be connected yet, so nothing is launched until it is. Once connected, one coordinator alarm stops runners that are unclaimed or past their lifetime, backs off a label whose launches fail, pauses it to one probe launch once the retry limit is passed and runs a five-minute backfill. The concurrent maximum of 8 is the `RunnerContainer` `max_instances` in `wrangler.jsonc`.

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
