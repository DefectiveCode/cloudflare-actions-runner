import type { Runner } from './container';
import type { Coordinator } from './coordinator';

export interface Env {
    COORDINATOR: DurableObjectNamespace<Coordinator>;
    RUNNERS: DurableObjectNamespace<Runner>;
    CF_VERSION_METADATA: WorkerVersionMetadata;
    RESET_OWNER?: string;
}
