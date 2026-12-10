import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { COOKIE, crearValorCookie } from '../../lib/session';
import { identificarPersona } from '../../lib/auth';
import { json, leerJson } from '../../lib/http';
import { AppError, errorPublico } from '../../lib/errors';
import { objeto } from '../../lib/validation';

export const POST: APIRoute = async context => {
	try {
		if (!env.MEMAN_PASSWORD || !env.PAYA_PASSWORD || env.SESSION_SECRET?.length < 32 || !env.SESSION_SECRET || !env.LOGIN_LIMITER) throw new AppError('La autenticación no está configurada.', 503);
		// Binding compartido por instancias, sin nuevas tablas ni contadores en memoria.
		const { success } = await env.LOGIN_LIMITER.limit({ key: `login:${context.request.headers.get('CF-Connecting-IP') ?? 'local'}` });
		if (!success) return json({ error: 'Demasiados intentos. Espera un minuto.' }, 429, { 'Retry-After': '60' });
		const b = objeto(await leerJson(context.request));
		if (typeof b.password !== 'string' || !b.password || b.password.length > 1024) throw new AppError('Contraseña inválida.');
		const persona = await identificarPersona(b.password, env);
		if (!persona) return json({ valido: false, error: 'Contraseña incorrecta.' }, 401);
		context.cookies.set(COOKIE.nombre, await crearValorCookie(env.SESSION_SECRET, persona), { httpOnly: true, secure: import.meta.env.PROD || context.url.protocol === 'https:', sameSite: 'lax', path: '/', maxAge: COOKIE.maxAgeSegundos });
		return json({ valido: true });
	} catch (error) { const e = errorPublico(error); return json({ error: e.error }, e.status); }
};
