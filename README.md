<p align="center">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://defectivecode.com/logos/logo-animated-dark.png">
      <img width="450" alt="Defective Code Logo" src="https://defectivecode.com/logos/logo-animated-light.png">
    </picture>
</p>

# Cloudflare Actions Runner

Cloudflare Actions Runner runs GitHub Actions jobs on Linux x64 Cloudflare Containers in your own Cloudflare account, using GitHub’s official runner image.

Read the [setup guide](docs/en.md) to deploy it, connect GitHub, choose [machine types](docs/en.md#machine-types), and [uninstall](docs/en.md#uninstalling).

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

```sh
bun run dev
bun run build
bun run preview
bun run deploy
```

One TanStack Start Worker in `app/` serves the dashboard and the runners. `dev` and `preview` run it locally and need Docker for the runner container and Node.js, because the Cloudflare Vite plugin does not run under the Bun runtime. `build` writes `dist/`, type-checks and regenerates `app/routeTree.gen.ts`; commit it when routes change.

## Database changes

The installation’s database schema lives in `app/server/schema.ts` and `app/server/auth-schema.ts`, and the SQL migrations live in `drizzle/`. To change the schema, edit the schema file, run `bun run db:make <change>` and commit the new `.sql` file and updated `drizzle/migrations.js`. Pending migrations run when the Durable Object next starts, tracked by name in `__drizzle_migrations`, so never edit or delete one that has been deployed.

Review the generated SQL before committing it; `tests/migrations.test.ts` fails if the migrated database drifts from the schema.

## Live updates

Open pages follow the installation over one WebSocket. The server never sends data: it says which query keys went stale, and the page refetches the ones it is showing through the usual server function, which checks what the caller may read.

To make a new page live:

1. Add its key to `liveKeys` in `app/lib/live/keys.ts`. A reconnect reloads the route context and refetches the active queries for every key listed there, except `session` and the run stamps (`runSignals`).
2. Use it in the query: `queryOptions({ queryKey: liveKeys.invites, queryFn })`. Extra segments, such as filters, go after it.
3. Publish it from the Coordinator method that writes the data, after the write: `this.publishLive([liveKeys.invites], 'admins')`.

The audience is `'everyone'`, `'admins'` or `{ users: [userId] }`. It must not be wider than who may read the query, and a key may carry only ids that audience can already see. For data that belongs to one person, send the bare key to `{ users: [userId] }`. When a write changes what someone may see, such as their role, also publish `liveKeys.session` to them; their page reloads its route context.

Data that changes with time alone, such as accruing cost, keeps a `refetchInterval`. Cover a new publish in `tests/live-publish.test.ts`, which asserts what an admin, a viewer and another member each receive.

`app/lib/live/client.ts`, `use-live-socket.ts`, `protocol.ts` and `app/server/live.ts` know nothing about this app's features; keep it that way.

## Community support

Ask GitHub Actions questions on [Stack Overflow](https://stackoverflow.com/questions/tagged/github-actions).
To report a bug or suggest a feature, [open an issue](https://github.com/DefectiveCode/cloudflare-actions-runner/issues/new/choose).
For security vulnerabilities, follow the private reporting instructions in [SECURITY.md](SECURITY.md).

## License

The MIT License (MIT). Please see [License File](LICENSE.md) for more information.
