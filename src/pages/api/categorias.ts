import { endpoint } from '../../lib/http';
export const GET = endpoint((api, c) => api.categorias(c.url.searchParams.get('activas') === 'true'));
export const POST = endpoint((api, _c, b) => api.guardarCategoria(b), 201, true);
export const PUT = endpoint((api, _c, b) => api.guardarCategoria(b, true), 200, true);
export const DELETE = endpoint((api, c) => api.desactivarCategoria(c.url.searchParams.get('id')));
