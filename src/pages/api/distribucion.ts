import { endpoint } from '../../lib/http';
import { mesReferenciaActual } from '../../lib/format';
export const GET = endpoint((api, c) => api.distribucion(c.url.searchParams.get('mes') ?? mesReferenciaActual()));
