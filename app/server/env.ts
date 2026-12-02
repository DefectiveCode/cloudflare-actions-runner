import type { Runner } from './container';
import type { Coordinator } from './coordinator';

export interface Env {
    ASSETS: Fetcher;
    COORDINATOR: DurableObjectNamespace<Coordinator>;
    RUNNERS: DurableObjectNamespace<Runner>;
    CF_VERSION_METADATA: WorkerVersionMetadata;
    RESET_OWNER?: string;
    ACCESS_AUD?: string;
    ACCESS_TEAM_DOMAIN?: string;
}
