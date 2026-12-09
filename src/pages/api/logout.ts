import type { APIRoute } from 'astro';
import { COOKIE } from '../../lib/session';
export const POST: APIRoute = context => {
	context.cookies.delete(COOKIE.nombre, { path: '/', httpOnly: true, secure: import.meta.env.PROD || context.url.protocol === 'https:', sameSite: 'lax' });
	return context.redirect('/login', 303);
};
