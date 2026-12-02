import { bundle, start } from '../tests/runtime';

const runtime = start(await bundle('spike/order.ts'), { durableObjects: { P: { className: 'Probe', useSQLite: true } } });
const stub = (await runtime.getDurableObjectNamespace('P')).getByName('x') as unknown as { seen(): Promise<string[]> };
console.log(await stub.seen());
await runtime.dispose();
