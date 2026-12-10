import { navigate } from 'astro:transitions/client';
import { rutaRegreso } from './ui';
import type { PlantillaCategoria } from './types';
export class ErrorSolicitud extends Error {
	constructor(message: string, public codigo?: string, public plantilla?: PlantillaCategoria) { super(message); }
}

export function alCargar<T extends Element>(selector: string, iniciar: (elemento: T) => void) {
	const iniciados = new WeakSet<Element>();
	const ejecutar = () => document.querySelectorAll<T>(selector).forEach(elemento => {
		if (iniciados.has(elemento)) return;
		iniciados.add(elemento); iniciar(elemento);
	});
	document.addEventListener('astro:page-load', ejecutar);
	ejecutar();
}
export async function solicitar<T>(url: string, method: string, cuerpo?: unknown): Promise<T> {
	let response: Response;
	try { response = await fetch(url, { method, headers: cuerpo === undefined ? undefined : { 'Content-Type': 'application/json' }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) }); }
	catch { throw new Error('No pudimos conectar. Revisa tu conexión e intenta de nuevo.'); }
	const data = await response.json().catch(() => ({}));
	if (!response.ok) throw new ErrorSolicitud(response.status === 401 && url !== '/api/login' ? 'Tu sesión terminó. Inicia sesión de nuevo.' : data.error ?? 'No pudimos completar la operación. Intenta de nuevo.', data.codigo, data.plantilla);
	return data as T;
}
export function ocupado(form: HTMLFormElement, valor: boolean) {
	form.setAttribute('aria-busy', String(valor));
	form.querySelectorAll<HTMLButtonElement>('button').forEach(b => b.disabled = valor);
}
export function mostrarError(elemento: HTMLElement, error: unknown) {
	elemento.textContent = error instanceof Error ? error.message : 'Ocurrió un error. Intenta de nuevo.';
	elemento.hidden = false;
	elemento.focus();
}
export async function volverConExito(destino: string, mensaje: string) {
	const ruta = rutaRegreso(destino);
	try { sessionStorage.setItem('varcasa:aviso', mensaje); } catch {}
	document.dispatchEvent(new CustomEvent('varcasa:aviso', { detail: mensaje }));
	try { await navigate(ruta, { history: 'replace' }); }
	catch { window.location.assign(ruta); }
}
export function navegarFormulario(form: HTMLFormElement) {
	const parametros = new URLSearchParams();
	for (const [nombre, valor] of new FormData(form)) if (typeof valor === 'string' && valor) parametros.set(nombre, valor);
	void navigate(`${new URL(form.action).pathname}?${parametros}`);
}
