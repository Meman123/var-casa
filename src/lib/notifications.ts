import type { AccionAuditoria, Persona } from './types.ts';

export interface EventoNotificacion {
	event_id: string;
	actor: Persona;
	accion: AccionAuditoria;
	entidad: 'gasto' | 'transferencia';
	entidad_id: number;
	origen: string;
	datos_anteriores: Record<string, unknown> | null;
	datos_nuevos: Record<string, unknown> | null;
	contexto: { categoria_nombre?: string; categoria_anterior_nombre?: string };
	created_at: string;
}
export interface ContextoSegundoPlano { waitUntil(promesa: Promise<unknown>): void }
interface SecretosWebhook { VAR_CASA_WEBHOOK_URL?: string; VAR_CASA_WEBHOOK_SECRET?: string }
export type AlConfirmarMovimiento = (evento: EventoNotificacion) => void;

type FaseEnvio = 'url' | 'programacion' | 'preparacion' | 'fetch' | 'respuesta';
type TipoFallo = 'timeout' | 'excepcion_fetch' | 'url_invalida' | 'conexion' | 'http' | 'otra_excepcion';
function campoError(error: unknown, campo: string): unknown {
	try { return error && typeof error === 'object' ? (error as Record<string, unknown>)[campo] : undefined; }
	catch { return undefined; }
}

/** Solo texto acotado: nunca se imprime el Error, su stack, headers ni el payload. */
function sanitizar(texto: unknown, secretos: SecretosWebhook, evento: EventoNotificacion): string {
	let limpio = typeof texto === 'string' ? texto : 'Sin mensaje de texto.';
	const privados = new Set<string>();
	const agregar = (valor: unknown) => {
		if (typeof valor !== 'string' && typeof valor !== 'number') return;
		const cadena = String(valor);
		if (cadena) {
			privados.add(cadena); privados.add(JSON.stringify(cadena).slice(1,-1));
			try { privados.add(encodeURIComponent(cadena)); } catch { /* Unicode inválido: conservar la redacción literal y JSON. */ }
		}
	};
	agregar(secretos.VAR_CASA_WEBHOOK_SECRET); agregar(secretos.VAR_CASA_WEBHOOK_URL);
	try {
		const url = new URL(secretos.VAR_CASA_WEBHOOK_URL!);
		for (const parte of [url.href,url.host,url.hostname,url.username,url.password]) agregar(parte);
		for (const parte of [url.pathname,url.search,url.hash]) if (parte.length > 1) agregar(parte);
	} catch { /* La URL inválida completa también se oculta arriba. */ }
	const vistos = new WeakSet<object>();
	function datos(valor: unknown) {
		if (valor && typeof valor === 'object') {
			if (vistos.has(valor)) return; vistos.add(valor);
			for (const dato of Object.values(valor)) datos(dato);
		} else if (typeof valor === 'string' || typeof valor === 'number') {
			agregar(valor);
			if (/^\d+\.\d{1,2}$/.test(String(valor))) agregar(String(valor).replace(/\.00$/, ''));
		}
	}
	datos(evento.datos_anteriores); datos(evento.datos_nuevos); datos(evento.contexto);
	// Sustituir primero los valores largos evita dejar fragmentos de un secreto.
	for (const valor of [...privados].sort((a,b) => b.length-a.length)) limpio = limpio.split(valor).join('[oculto]');
	return limpio
		.replace(/\b(?:https?|wss?):\/\/[^\s"'<>]+/gi, '[url omitida]')
		.replace(/\{[\s\S]*\}|\[[\s\S]*\]/g, '[contenido omitido]')
		.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0,500);
}

function registrarFallo(error: unknown, fase: FaseEnvio, inicio: number, secretos: SecretosWebhook, evento: EventoNotificacion, signal?: AbortSignal, estado?: number): void {
	const causa = campoError(error,'cause');
	const nombre = campoError(error,'name'), mensaje = campoError(error,'message') ?? error;
	const codigo = campoError(causa,'code') ?? campoError(error,'code');
	const detalle = [mensaje,campoError(causa,'message'),codigo].filter(v => typeof v === 'string').join(' ');
	let tipo: TipoFallo = 'otra_excepcion';
	if (estado !== undefined) tipo = 'http';
	else if (fase === 'url') tipo = 'url_invalida';
	else if (signal?.aborted || nombre === 'TimeoutError' || /\b(?:ETIMEDOUT|UND_ERR_(?:CONNECT|HEADERS|BODY)_TIMEOUT)\b/i.test(detalle)) tipo = 'timeout';
	else if (fase === 'fetch') {
		if (/\b(?:ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|EPIPE|CERT_[A-Z_]+|ERR_TLS_[A-Z_]+)\b|connection (?:lost|refused|reset|closed|failed)|network connection|DNS|TLS|SSL|certificate/i.test(detalle)) tipo = 'conexion';
		else tipo = 'excepcion_fetch';
	}
	const excepcion = {
		nombre: sanitizar(typeof nombre === 'string' ? nombre : typeof error,secretos,evento),
		mensaje: sanitizar(mensaje,secretos,evento),
	};
	console.warn('Notificación financiera: diagnóstico de fallo.', {
		tipo, fase, duracion_ms: Math.max(0,Math.round(performance.now()-inicio)),
		...(estado === undefined ? {} : { estado }), ...excepcion,
		...(!causa && typeof codigo === 'string' && /^[A-Z][A-Z0-9_]{1,60}$/.test(codigo) ? { codigo: sanitizar(codigo,secretos,evento) } : {}),
		...(causa ? { causa: {
			nombre: sanitizar(campoError(causa,'name') ?? typeof causa,secretos,evento),
			mensaje: sanitizar(campoError(causa,'message') ?? causa,secretos,evento),
			...(typeof codigo === 'string' && /^[A-Z][A-Z0-9_]{1,60}$/.test(codigo) ? { codigo: sanitizar(codigo,secretos,evento) } : {}),
		} } : {}),
	});
}

/** Solo recibe eventos confirmados. Ningún error del webhook llega al usuario. */
export function programarNotificacion(evento: EventoNotificacion, secretos: SecretosWebhook, contexto?: ContextoSegundoPlano, enviar: typeof fetch = fetch): void {
	if (evento.entidad !== 'gasto' && evento.entidad !== 'transferencia') return;
	if (!secretos.VAR_CASA_WEBHOOK_URL || !secretos.VAR_CASA_WEBHOOK_SECRET) {
		console.warn('Notificación financiera omitida: faltan variables del webhook.'); return;
	}
	if (!contexto) { console.warn('Notificación financiera omitida: contexto de ejecución no disponible.'); return; }
	const inicio = performance.now();
	let fase: FaseEnvio = 'url';
	try {
		const url = new URL(secretos.VAR_CASA_WEBHOOK_URL);
		if (url.protocol !== 'https:' || url.username || url.password) {
			registrarFallo(new TypeError('El webhook requiere HTTPS y una URL sin credenciales.'),fase,inicio,secretos,evento); return;
		}
		fase = 'programacion';
		contexto.waitUntil(entregar(url.href, secretos.VAR_CASA_WEBHOOK_SECRET, evento, enviar, inicio, secretos));
	} catch (error) {
		registrarFallo(error,fase,inicio,secretos,evento);
	}
}

async function entregar(url: string, secreto: string, evento: EventoNotificacion, enviar: typeof fetch, inicio: number, secretos: SecretosWebhook): Promise<void> {
	let fase: FaseEnvio = 'preparacion', signal: AbortSignal | undefined;
	try {
		signal = AbortSignal.timeout(5000);
		const opciones: RequestInit = {
			method: 'POST', redirect: 'error', signal,
			headers: { 'Content-Type': 'application/json', 'X-Var-Casa-Secret': secreto },
			body: JSON.stringify(evento),
		};
		fase = 'fetch';
		const respuesta = await enviar(url, opciones);
		fase = 'respuesta';
		if (!respuesta.ok) registrarFallo(new Error('Respuesta HTTP no exitosa.'),fase,inicio,secretos,evento,signal,respuesta.status);
		await respuesta.body?.cancel();
	} catch (error) {
		registrarFallo(error,fase,inicio,secretos,evento,signal);
	}
}
