import { endpoint } from '../../lib/http';
export const GET = endpoint((api, c) => api.plantillas(c.url.searchParams.get('categoria_id') ?? undefined));
