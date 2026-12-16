/* Spesifikasi OpenAPI 3.1 untuk REST API v1, dibangun dari tabel rute (routes.js) agar dokumentasi selalu sesuai kode. */
import { ROUTES } from './routes';

export const API_VERSION = 'v1';
export const BASE_PATH = '/api/v1';

const envelope = { $ref: '#/components/schemas/Envelope' };
const errorRef = { $ref: '#/components/schemas/Error' };
const ERR = {
  400: 'Permintaan tidak valid', 401: 'Belum login / token tidak valid (AUTH-005, AUTH-014)', 403: 'Tidak memiliki hak akses (ACC-403)',
  404: 'Tidak ditemukan', 409: 'Konflik status data', 413: 'Body terlalu besar', 429: 'Terlalu banyak permintaan', 500: 'Kesalahan server',
};

export function openApiSpec({ version = '0.0.0', serverUrl = BASE_PATH } = {}) {
  const paths = {};
  for (const r of ROUTES) {
    const params = [
      ...[...r.path.matchAll(/\{(\w+)\}/g)].map(m => ({ name: m[1], in: 'path', required: true, schema: { type: 'string' } })),
      ...(r.query || []).map(q => ({ name: q.name, in: 'query', required: !!q.required, description: q.description, schema: { type: 'string' } })),
    ];
    const op = {
      tags: [r.tag], summary: r.summary, operationId: `${r.method.toLowerCase()}${r.path.replace(/\{(\w+)\}/g, 'By_$1').replace(/[^A-Za-z0-9]+(.)?/g, (_, c) => (c ? c.toUpperCase() : ''))}`,
      ...(params.length ? { parameters: params } : {}),
      ...(r.body ? { requestBody: { required: true, description: r.body, content: { 'application/json': { schema: { type: 'object' } } } } } : {}),
      responses: {
        200: { description: 'Berhasil', content: { 'application/json': { schema: envelope } } },
        ...(r.method === 'POST' && r.path === '/patients' ? { 201: { description: 'Dibuat', content: { 'application/json': { schema: envelope } } }, 207: { description: 'Batch: hasil per item', content: { 'application/json': { schema: envelope } } } } : {}),
        ...Object.fromEntries(Object.entries(ERR).map(([s, d]) => [s, { description: d, content: { 'application/json': { schema: errorRef } } }])),
      },
      security: r.auth === 'public' ? [] : r.auth === 'token' ? [{ bearerAuth: [] }] : [{ bearerAuth: [] }, { cookieAuth: [] }],
    };
    (paths[r.path] ||= {})[r.method.toLowerCase()] = op;
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'RME NOTOPURO REST API', version: `${API_VERSION} (aplikasi ${version})`,
      description: 'API REST Rekam Medis Elektronik. Autentikasi: Bearer token dari POST /auth/token (atau sesi cookie web pada origin yang sama). '
        + 'Hak akses mengikuti golongan/override akun (RBAC + ABAC). Respons sukses: { data, meta }. Respons galat: { error: { code, message, field? }, meta }. '
        + 'Header opsional: X-Request-Id (dilacak & dikembalikan), X-Idempotency-Key (aksi tulis klinis/farmasi: kirim ulang aman).',
    },
    servers: [{ url: serverUrl }],
    tags: [...new Set(ROUTES.map(r => r.tag))].map(name => ({ name })),
    paths,
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        cookieAuth: { type: 'apiKey', in: 'cookie', name: 'rme_session' },
      },
      schemas: {
        Meta: { type: 'object', properties: { api_version: { type: 'string' }, request_id: { type: 'string' } } },
        Envelope: { type: 'object', required: ['data', 'meta'], properties: { data: {}, meta: { $ref: '#/components/schemas/Meta' } } },
        Error: {
          type: 'object', required: ['error', 'meta'],
          properties: {
            error: { type: 'object', required: ['code', 'message'], properties: { code: { type: 'string' }, message: { type: 'string' }, field: { type: 'string' }, details: { type: 'object' } } },
            meta: { $ref: '#/components/schemas/Meta' },
          },
        },
      },
    },
  };
}
