import { createApiServer } from '@/lib/api_server';

/* REST API v1 (/api/v1/...): gateway berversi, lihat lib/api_server/README.md dan GET /api/v1/openapi.json */
const api = createApiServer();
export const GET = api.GET;
export const HEAD = api.HEAD;
export const POST = api.POST;
export const PUT = api.PUT;
export const PATCH = api.PATCH;
export const DELETE = api.DELETE;
export const OPTIONS = api.OPTIONS;
