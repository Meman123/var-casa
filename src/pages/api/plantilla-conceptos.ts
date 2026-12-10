import { endpoint } from '../../lib/http';
export const GET = endpoint((api, c) => api.conceptos(c.url.searchParams.get('categoria_id') ?? undefined));
export const POST = endpoint((api, _c, b) => api.guardarConcepto(b), 201, true);
export const PUT = endpoint((api, _c, b) => api.guardarConcepto(b, true), 200, true);
