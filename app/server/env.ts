import type { RunnerContainer } from './container';
import type { Coordinator } from './coordinator';

export interface Env {
    COORDINATOR: DurableObjectNamespace<Coordinator>;
    RUNNER: DurableObjectNamespace<RunnerContainer>;
    CF_VERSION_METADATA: WorkerVersionMetadata;
    RESET_OWNER?: string;
    WEBHOOK_SECRET?: string;
}
