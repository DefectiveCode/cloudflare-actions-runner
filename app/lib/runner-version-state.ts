import type { ReportedDownload, RunnerSupport } from './runner-version';

export const versionState = ({ state }: RunnerSupport, reported: ReportedDownload | null) =>
    reported && !reported.downloaded ? 'download_failed' : state;
