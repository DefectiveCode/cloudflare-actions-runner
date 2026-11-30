import { queryOptions } from '@tanstack/react-query';
import { createServerFn } from '@tanstack/react-start';
import { jobs, snapshotAt } from '../../proof';

export const getSnapshot = createServerFn({ method: 'GET' }).handler(() => ({ snapshotAt, jobs }));

export const snapshotQuery = () => queryOptions({ queryKey: ['snapshot'], queryFn: () => getSnapshot() });
