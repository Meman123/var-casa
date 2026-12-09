import { endpoint } from '../../lib/http';
import { filtros } from '../../lib/validation';
export const GET = endpoint((api, c) => c.url.searchParams.has('id') ? api.gasto(c.url.searchParams.get('id')) : api.gastos(filtros(c.url.searchParams)));
export const POST = endpoint((api, _c, b) => api.guardarGasto(b), 201, true);
export const PUT = endpoint((api, _c, b) => api.guardarGasto(b, true), 200, true);
export const DELETE = endpoint((api, c) => api.eliminarGasto(c.url.searchParams.get('id')));
