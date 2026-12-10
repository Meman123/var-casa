import type { PlantillaCategoria } from './types.ts';
export class AppError extends Error {
	constructor(message: string, public status = 400, public detalles?: { codigo: 'plantilla_actualizada'; plantilla: PlantillaCategoria }) { super(message); }
}
export function errorPublico(error: unknown): { error: string; status: number; detalles?: AppError['detalles'] } {
	if (error instanceof AppError) return { error: error.message, status: error.status, ...(error.detalles ? { detalles: error.detalles } : {}) };
	const codigo = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
	if (codigo === '23505') return { error: 'Ya existe una categoría con ese nombre.', status: 409 };
	if (codigo === '23503') return { error: 'La categoría seleccionada no existe.', status: 400 };
	if (codigo === '23514' || codigo === '22003') return { error: 'Los valores no cumplen las restricciones.', status: 400 };
	// El error original puede contener parámetros o credenciales de conexión.
	console.error('Fallo de servidor', typeof codigo === 'string' ? codigo : 'sin código');
	return { error: 'No se pudo completar la operación. Intenta de nuevo.', status: 503 };
}
