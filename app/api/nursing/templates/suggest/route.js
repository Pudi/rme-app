import { ncRoute, json } from '@/lib/nursing-http';
import { templateSuggestion, MENU } from '@/lib/nursing';

/* Bahan builder: luaran & intervensi dari mapping TERBIT untuk satu diagnosis */
export const GET = ncRoute(async req => json(await templateSuggestion(req.nextUrl.searchParams.get('sdki'))), [MENU.cts, MENU.review]);
