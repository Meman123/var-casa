import { env } from 'cloudflare:workers';
import pg from 'pg';
import { AppError } from './errors';
import { Servicios } from './services';
import type { ContextoOperacion } from './types';
import { programarNotificacion, type ContextoSegundoPlano } from './notifications';

/** Un cliente por petición; Hyperdrive mantiene el pool de conexiones reales. */
export async function conBaseDatos<T>(trabajo: (db: pg.Client) => Promise<T>): Promise<T> {
	if (!env.HYPERDRIVE?.connectionString) throw new AppError('Falta configurar la conexión de la aplicación.', 503);
	const db = new pg.Client({ connectionString: env.HYPERDRIVE.connectionString, connectionTimeoutMillis: 10000, query_timeout: 15000, statement_timeout: 12000, application_name: 'var-casa' });
	try { await db.connect(); return await trabajo(db); }
	finally { await db.end().catch(() => {}); }
}
export function conServicios<T>(trabajo: (servicios: Servicios) => Promise<T>, contexto?: ContextoOperacion, cfContext?: ContextoSegundoPlano): Promise<T> {
	return conBaseDatos(db => trabajo(new Servicios(db, contexto, env.SESSION_SECRET, evento => programarNotificacion(evento, env, cfContext))));
}
