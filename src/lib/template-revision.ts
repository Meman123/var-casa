import { AppError } from './errors.ts';
import type { ConceptoPlantilla } from './types.ts';

/** Una revisión firmada impide confirmar precios que el cliente haya inventado. */
export async function revisionPlantilla(categoria: number, conceptos: ConceptoPlantilla[], secreto?: string): Promise<string> {
	if (!secreto) throw new AppError('Falta configurar la firma de la aplicación.', 503);
	const encoder = new TextEncoder();
	const key = await crypto.subtle.importKey('raw', encoder.encode(secreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
	const datos = JSON.stringify([categoria, conceptos.map(c => [c.id,c.nombre,c.precio_unitario,c.orden])]);
	const firma = await crypto.subtle.sign('HMAC', key, encoder.encode(datos));
	return [...new Uint8Array(firma)].map(b => b.toString(16).padStart(2, '0')).join('');
}
