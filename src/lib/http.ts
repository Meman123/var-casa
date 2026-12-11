import type { APIContext, APIRoute } from 'astro';
import { AppError, errorPublico } from './errors';
import { conServicios } from './db';
import type { Servicios } from './services';
import { contextoWeb } from './auth';

export function json(cuerpo: unknown, status = 200, headers: HeadersInit = {}): Response {
	return new Response(JSON.stringify(cuerpo), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers } });
}
export async function leerJson(request: Request): Promise<unknown> {
	if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new AppError('Se requiere Content-Type application/json.', 415);
	// Límite también para cuerpos sin Content-Length.
	const reader = request.body?.getReader();
	if (!reader) throw new AppError('Cuerpo JSON requerido.');
	let size = 0;
	const chunks: Uint8Array[] = [];
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			size += value.byteLength;
			if (size > 16384) { await reader.cancel(); throw new AppError('Solicitud demasiado grande.', 413); }
			chunks.push(value);
		}
		const bytes = new Uint8Array(size);
		let offset = 0;
		for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
		try { return JSON.parse(new TextDecoder().decode(bytes)); }
		catch { throw new AppError('JSON inválido.'); }
	} finally { reader.releaseLock(); }
}
export function endpoint(trabajo: (api: Servicios, context: APIContext, cuerpo: unknown) => Promise<unknown>, status = 200, conCuerpo = false): APIRoute {
	return async context => {
		try {
			const contexto = contextoWeb(context.locals.session);
			const cuerpo = conCuerpo ? await leerJson(context.request) : undefined;
			return json(await conServicios(api => trabajo(api, context, cuerpo), contexto, context.locals.cfContext), status);
		} catch (error) { const e = errorPublico(error); return json({ error: e.error, ...e.detalles }, e.status); }
	};
}
