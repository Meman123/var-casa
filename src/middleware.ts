import { defineMiddleware } from 'astro:middleware';
import { env } from 'cloudflare:workers';
import { COOKIE, leerSesion } from './lib/session.ts';
import { origenPermitido } from './lib/security.ts';

export const onRequest = defineMiddleware(async (context, next) => {
	const pathname = context.url.pathname.replace(/\/+$/, '') || '/';
	const esApi = pathname === '/api' || pathname.startsWith('/api/');
	const respuesta = (error: string, status: number) => new Response(JSON.stringify({ error }), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
	if (!origenPermitido(context.request)) return respuesta('Origen de la solicitud no permitido.', 403);
	const sesion = env.SESSION_SECRET?.length >= 32 ? await leerSesion(env.SESSION_SECRET, context.cookies.get(COOKIE.nombre)?.value) : { autenticado: false as const, persona: null };
	context.locals.session = sesion;
	const { autenticado } = sesion;
	let response: Response;
	if (!autenticado && pathname !== '/login' && pathname !== '/api/login') {
		response = esApi ? respuesta('Inicia sesión para continuar.', 401) : context.redirect('/login', 302);
	} else if (autenticado && pathname === '/login') response = context.redirect('/', 302);
	else response = await next();
	response.headers.set('Cache-Control', 'private, no-store');
	response.headers.set('Vary', 'Cookie');
	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('X-Frame-Options', 'DENY');
	response.headers.set('Referrer-Policy', 'same-origin');
	return response;
});
