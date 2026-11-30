import { queryOptions } from '@tanstack/react-query';
import { createServerFn } from '@tanstack/react-start';
import { mockSnapshot } from './mock';

export const getSnapshot = createServerFn({ method: 'GET' }).handler(() => mockSnapshot());

export const snapshotQuery = () => queryOptions({ queryKey: ['snapshot'], queryFn: () => getSnapshot() });
