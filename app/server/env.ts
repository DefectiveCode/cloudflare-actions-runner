import type { Runner } from './container';
import type { Coordinator } from './coordinator';

export interface Env {
    ASSETS: Fetcher;
    CONTROLLER: DurableObjectNamespace<Coordinator>;
    RUNNERS: DurableObjectNamespace<Runner>;
    CF_VERSION_METADATA: WorkerVersionMetadata;
    EMAIL?: SendEmail;
    RESET_OWNER?: string;
    ACCESS_AUD?: string;
    ACCESS_TEAM_DOMAIN?: string;
}

declare global {
    const __SOURCE_REPOSITORY__: string | undefined;
}
