import { endpoint } from '../../lib/http';
import { filtros } from '../../lib/validation';
export const GET = endpoint((api, c) => c.url.searchParams.has('id') ? api.transferencia(c.url.searchParams.get('id')) : api.transferencias(filtros(c.url.searchParams)));
export const POST = endpoint((api, _c, b) => api.guardarTransferencia(b), 201, true);
export const PUT = endpoint((api, _c, b) => api.guardarTransferencia(b, true), 200, true);
export const DELETE = endpoint((api, c) => api.eliminarTransferencia(c.url.searchParams.get('id')));
