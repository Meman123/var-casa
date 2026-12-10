import { AppError } from './errors.ts';
import { passwordValida } from './security.ts';
import type { ContextoOperacion, Persona } from './types.ts';

interface SecretosLogin { MEMAN_PASSWORD?: string; PAYA_PASSWORD?: string; SESSION_SECRET?: string }
export async function identificarPersona(password: string, secretos: SecretosLogin): Promise<Persona | null> {
	const { MEMAN_PASSWORD, PAYA_PASSWORD, SESSION_SECRET } = secretos;
	if (!MEMAN_PASSWORD || !PAYA_PASSWORD || !SESSION_SECRET || SESSION_SECRET.length < 32) throw new AppError('La autenticación no está configurada.', 503);
	// Siempre completar ambas comparaciones. Nunca detenerse al encontrar la primera.
	const [iguales, meman, paya] = await Promise.all([
		passwordValida(MEMAN_PASSWORD, PAYA_PASSWORD, SESSION_SECRET),
		passwordValida(password, MEMAN_PASSWORD, SESSION_SECRET),
		passwordValida(password, PAYA_PASSWORD, SESSION_SECRET),
	]);
	if (iguales) throw new AppError('La autenticación no está configurada.', 503);
	return meman ? 'meman' : paya ? 'paya' : null;
}
export function personaDeSesion(sesion: unknown): Persona {
	if (!sesion || typeof sesion !== 'object' || !('autenticado' in sesion) || sesion.autenticado !== true || !('persona' in sesion) || (sesion.persona !== 'meman' && sesion.persona !== 'paya')) throw new AppError('Inicia sesión para continuar.', 401);
	return sesion.persona;
}
/** Esta función recibe exclusivamente locals del middleware, nunca el body. */
export function contextoWeb(sesion: unknown): ContextoOperacion { return { actor: personaDeSesion(sesion), origen: 'web' }; }
