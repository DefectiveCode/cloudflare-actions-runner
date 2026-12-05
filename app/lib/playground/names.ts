export const now = Date.now();

export const iso = (secondsAgo = 0) => new Date(now - secondsAgo * 1000).toISOString();

export const day = 86_400;

export const longRepository = 'acme-platform-engineering-and-developer-experience/customer-facing-mobile-and-web-applications-monorepo';

export const longBranch = 'dependabot/npm_and_yarn/apps/customer-dashboard/packages/design-system/typescript-eslint-and-friends-8.42.0';

export const longTitle =
    'Refactor the billing reconciliation pipeline so that retried webhook deliveries are idempotent across every region and tenant';

export const longJobName = 'integration-tests (postgres-17, node-24, shard 11 of 12, with-coverage-and-flaky-retries)';

export const sha = '9f1c2ab7d4e5f60718293a4b5c6d7e8f90a1b2c3';

export const unbroken = 'a'.repeat(90);
