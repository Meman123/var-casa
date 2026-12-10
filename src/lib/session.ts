// Manejo de la cookie de sesion httpOnly.
// No hay tabla de sesiones: /api/login determina la identidad y
// la sesion se implementa como un token firmado (HMAC-SHA256) que el propio Astro
// SSR emite y verifica. El secreto vive en la variable de entorno SESSION_SECRET.

import type { Persona, Sesion } from './types.ts';

const NOMBRE_COOKIE = 'var_casa_session';
const DIAS_VALIDEZ = 30;

async function obtenerClave(secreto: string): Promise<CryptoKey> {
	const codificador = new TextEncoder();
	return crypto.subtle.importKey(
		'raw',
		codificador.encode(secreto),
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign', 'verify'],
	);
}

function bufferAHex(buffer: ArrayBuffer): string {
	return Array.from(new Uint8Array(buffer))
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('');
}

export async function crearValorCookie(secreto: string, persona: Persona): Promise<string> {
	if (persona !== 'meman' && persona !== 'paya') throw new Error('Identidad de sesión inválida.');
	const expira = Date.now() + DIAS_VALIDEZ * 24 * 60 * 60 * 1000;
	const payload = `v2.${persona}.${expira}`;
	const clave = await obtenerClave(secreto);
	const firma = await crypto.subtle.sign('HMAC', clave, new TextEncoder().encode(payload));
	return `${payload}.${bufferAHex(firma)}`;
}

export async function leerSesion(secreto: string, valor: string | undefined): Promise<Sesion> {
	const invalida: Sesion = { autenticado: false, persona: null };
	if (!valor || !secreto || valor.length > 160) return invalida;

	const partes = valor.split('.');
	if (partes.length !== 4) return invalida;

	const [marca, persona, expiraStr, firmaHex] = partes;
	if (marca !== 'v2' || (persona !== 'meman' && persona !== 'paya')) return invalida;

	const expira = Number(expiraStr);
	if (!/^\d+$/.test(expiraStr) || !Number.isSafeInteger(expira) || Date.now() >= expira) return invalida;

	const payload = `${marca}.${persona}.${expiraStr}`;
	const clave = await obtenerClave(secreto);
	if (!/^[a-f0-9]{64}$/.test(firmaHex)) return invalida;
	const firma = Uint8Array.from(firmaHex.match(/../g)!, par => parseInt(par, 16));
	return await crypto.subtle.verify('HMAC', clave, firma, new TextEncoder().encode(payload)) ? { autenticado: true, persona } : invalida;
}

export async function cookieEsValida(secreto: string, valor: string | undefined): Promise<boolean> {
	return (await leerSesion(secreto, valor)).autenticado;
}

export const COOKIE = {
	nombre: NOMBRE_COOKIE,
	maxAgeSegundos: DIAS_VALIDEZ * 24 * 60 * 60,
};
