import { endpoint } from '../../lib/http';
import { filtrosActividad } from '../../lib/validation';
export const GET = endpoint((api, context) => api.actividad(filtrosActividad(context.url.searchParams)));
