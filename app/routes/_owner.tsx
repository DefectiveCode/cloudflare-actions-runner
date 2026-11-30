import { createFileRoute } from '@tanstack/react-router';
import { verifyOwner } from '~/lib/auth';

export const Route = createFileRoute('/_owner')({ beforeLoad: () => verifyOwner() });
