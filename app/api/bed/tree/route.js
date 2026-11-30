import { bedRoute, json } from '@/lib/rwm-http';
import { locationTree } from '@/lib/rwm';

export const GET = bedRoute(async () => json(await locationTree()));
