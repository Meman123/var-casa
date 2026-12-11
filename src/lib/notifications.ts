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

/** Solo recibe eventos confirmados. Ningún error del webhook llega al usuario. */
export function programarNotificacion(evento: EventoNotificacion, secretos: SecretosWebhook, contexto?: ContextoSegundoPlano, enviar: typeof fetch = fetch): void {
	if (evento.entidad !== 'gasto' && evento.entidad !== 'transferencia') return;
	if (!secretos.VAR_CASA_WEBHOOK_URL || !secretos.VAR_CASA_WEBHOOK_SECRET) {
		console.warn('Notificación financiera omitida: faltan variables del webhook.'); return;
	}
	if (!contexto) { console.warn('Notificación financiera omitida: contexto de ejecución no disponible.'); return; }
	try {
		const url = new URL(secretos.VAR_CASA_WEBHOOK_URL);
		if (url.protocol !== 'https:' || url.username || url.password) {
			console.warn('Notificación financiera omitida: configuración del webhook inválida.'); return;
		}
		contexto.waitUntil(entregar(url.href, secretos.VAR_CASA_WEBHOOK_SECRET, evento, enviar));
	} catch {
		// No imprimir URL, headers, respuesta, snapshots ni el error original.
		console.warn('Notificación financiera omitida: no se pudo programar el envío.');
	}
}

async function entregar(url: string, secreto: string, evento: EventoNotificacion, enviar: typeof fetch): Promise<void> {
	try {
		const respuesta = await enviar(url, {
			method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
			headers: { 'Content-Type': 'application/json', 'X-Var-Casa-Secret': secreto },
			body: JSON.stringify(evento),
		});
		if (!respuesta.ok) console.warn('Notificación financiera: respuesta HTTP no exitosa.', { estado: respuesta.status });
		await respuesta.body?.cancel();
	} catch {
		console.warn('Notificación financiera: fallo de red o tiempo de espera agotado.');
	}
}
