import { endpoint } from '../../lib/http';
import { filtros } from '../../lib/validation';
export const GET = endpoint((api, c) => api.movimientos(filtros(c.url.searchParams)));
