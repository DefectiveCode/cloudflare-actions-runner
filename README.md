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

One TanStack Start Worker in `app/` serves the dashboard and the runners. `dev` and `preview` run it locally (`preview` on `http://127.0.0.1:48174`) and need Docker for the runner container and Node.js, because the Cloudflare Vite plugin does not run under the Bun runtime. `build` writes `dist/`, type-checks and regenerates `app/routeTree.gen.ts`; commit it when routes change.

## Database changes

The installation’s database schema lives in `app/server/schema.ts`, and the SQL that builds it lives in `drizzle/`. To change the schema, edit the schema file, run `bun run db:generate --name <change>` and commit everything it writes. Pending migrations run when the Durable Object next starts, so never edit one that has been deployed.

Review the generated SQL before committing it: `drizzle-kit` `1.0.0-rc.6` leaves `NOT NULL` off text primary keys, so restore it on `deliveries.id` and `launches.name` if a migration recreates either table.

## Community support

Ask GitHub Actions questions on [Stack Overflow](https://stackoverflow.com/questions/tagged/github-actions).
To report a bug or suggest a feature, [open an issue](https://github.com/DefectiveCode/cloudflare-actions-runner/issues/new/choose).
For security vulnerabilities, follow the private reporting instructions in [SECURITY.md](SECURITY.md).

## License

The MIT License (MIT). Please see [License File](LICENSE.md) for more information.
