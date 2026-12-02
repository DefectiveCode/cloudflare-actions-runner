import { createAuth } from '../app/server/auth';

export const auth = createAuth({} as never, 'cli', { consume: () => false, claimed: () => false });
