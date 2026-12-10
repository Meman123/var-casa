import type pg from 'pg';
import { AppError } from './errors.ts';
import type { AccionAuditoria, ContextoOperacion, EntidadAuditoria } from './types.ts';

const tablas = { gasto: 'public.gastos', transferencia: 'public.pagos_saldo', categoria: 'public.categorias', plantilla_concepto: 'public.plantilla_conceptos' } as const;
const nombres = { gasto: 'Gasto', transferencia: 'Transferencia', categoria: 'Categoría', plantilla_concepto: 'Concepto' } as const;
interface Mutacion { entidad: EntidadAuditoria; accion: AccionAuditoria; id?: number }
interface ResultadoMutacion<T> { id: number; resultado: T }

/** El JSON textual de PostgreSQL conserva NUMERIC, nulos y todos los campos. */
async function estadoPersistido(db: pg.Client, entidad: EntidadAuditoria, id: number, bloquear = false): Promise<string> {
	const r = await db.query<{ estado: string }>(`SELECT to_jsonb(registro)::text AS estado FROM ${tablas[entidad]} registro WHERE id=$1${bloquear ? ' FOR UPDATE' : ''}`, [id]);
	if (!r.rows[0]) throw new AppError(`${nombres[entidad]} ${entidad === 'gasto' || entidad === 'plantilla_concepto' ? 'no encontrado.' : 'no encontrada.'}`, 404);
	return r.rows[0].estado;
}

/** Una conexión, una transacción y un único punto de escritura del historial. */
export async function mutacionAuditada<T>(db: pg.Client, contexto: ContextoOperacion | undefined, mutacion: Mutacion, cambiar: (anterior: Record<string, unknown> | null) => Promise<ResultadoMutacion<T>>): Promise<T> {
	if (!contexto || (contexto.actor !== 'meman' && contexto.actor !== 'paya') || contexto.origen !== 'web') throw new AppError('Inicia sesión para continuar.', 401);
	await db.query('BEGIN');
	try {
		const anterior = mutacion.accion === 'create' ? null : await estadoPersistido(db, mutacion.entidad, mutacion.id!, true);
		const { id, resultado } = await cambiar(anterior === null ? null : JSON.parse(anterior));
		const nuevo = mutacion.accion === 'delete' ? null : await estadoPersistido(db, mutacion.entidad, id);
		// to_jsonb produce la misma representación canónica en ambas lecturas.
		// Los UPDATE de los servicios omiten escrituras sin cambios efectivos.
		if (mutacion.accion !== 'update' || anterior !== nuevo) {
			await db.query(`INSERT INTO public.audit_log (actor,accion,entidad,entidad_id,datos_anteriores,datos_nuevos,origen)
			 VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7)`, [contexto.actor,mutacion.accion,mutacion.entidad,id,anterior,nuevo,contexto.origen]);
		}
		await db.query('COMMIT');
		return resultado;
	} catch (error) { await db.query('ROLLBACK').catch(() => {}); throw error; }
}
