import type pg from 'pg';
import { AppError } from './errors.ts';
import { calcularSaldo, calcularTotales, type GrupoGasto, type GrupoTransferencia } from './finance.ts';
import { filtros, idValido, mesValido, objeto, validarCategoria, validarGasto, validarTransferencia } from './validation.ts';
import type { Categoria, Distribucion, Filtros, Gasto, Movimiento, Periodo, Transferencia } from './types.ts';

const categoriaCampos = `id, nombre, COALESCE(icono, 'tag') AS icono, COALESCE(color, '#0f9d71') AS color, activa`;
const gastoCampos = `g.id, g.categoria_id, c.nombre AS categoria_nombre, COALESCE(c.icono, 'tag') AS icono,
 COALESCE(c.color, '#0f9d71') AS color, g.descripcion, g.monto::text, to_char(g.fecha, 'YYYY-MM-DD') AS fecha,
 g.pagado_por, g.split_meman::text, g.split_paya::text`;
const pagoCampos = `id, de_quien, a_quien, monto::text, to_char(fecha, 'YYYY-MM-DD') AS fecha, descripcion`;

/** Solo los fragmentos estáticos internos forman SQL; todos los datos son parámetros. */
function condiciones(f: Filtros, alias: 'g' | 'p') {
	const values: unknown[] = [], partes: string[] = [];
	const agregar = (sql: string, valor: unknown) => { values.push(valor); partes.push(`${sql} $${values.length}`); };
	if (f.desde) agregar(`${alias}.fecha >=`, f.desde);
	if (f.hasta) agregar(`${alias}.fecha <=`, f.hasta);
	if (f.categoria_id) {
		if (alias === 'g') agregar('g.categoria_id =', f.categoria_id);
		else partes.push('FALSE'); // Las transferencias no tienen categoría.
	}
	if (f.pagado_por) {
		if (alias === 'g') agregar('g.pagado_por =', f.pagado_por);
		else if (f.pagado_por === 'conjunto') partes.push('FALSE');
		else agregar('p.de_quien =', f.pagado_por);
	}
	return { where: partes.length ? `WHERE ${partes.join(' AND ')}` : '', values };
}

export class Servicios {
	constructor(private db: pg.Client) {}
	async categorias(soloActivas = false): Promise<Categoria[]> {
		return (await this.db.query(`SELECT ${categoriaCampos} FROM categorias ${soloActivas ? 'WHERE activa' : ''} ORDER BY nombre, id`)).rows;
	}
	async guardarCategoria(valor: unknown, editar = false): Promise<Categoria> {
		const b = validarCategoria(valor);
		const values: unknown[] = [b.nombre, b.icono, b.color, b.activa];
		if (editar) values.push(idValido(objeto(valor).id));
		const sql = editar
			? `UPDATE categorias SET nombre=$1, icono=$2, color=$3, activa=$4 WHERE id=$5 RETURNING ${categoriaCampos}`
			: `INSERT INTO categorias (nombre,icono,color,activa) VALUES ($1,$2,$3,$4) RETURNING ${categoriaCampos}`;
		const r = await this.db.query(sql, values);
		if (!r.rows[0]) throw new AppError('Categoría no encontrada.', 404);
		return r.rows[0];
	}
	async desactivarCategoria(id: unknown) {
		const r = await this.db.query(`UPDATE categorias SET activa=FALSE WHERE id=$1 RETURNING ${categoriaCampos}`, [idValido(id)]);
		if (!r.rows[0]) throw new AppError('Categoría no encontrada.', 404);
		return r.rows[0] as Categoria;
	}
	async gasto(id: unknown): Promise<Gasto> {
		const r = await this.db.query(`SELECT ${gastoCampos} FROM gastos g JOIN categorias c ON c.id=g.categoria_id WHERE g.id=$1`, [idValido(id)]);
		if (!r.rows[0]) throw new AppError('Gasto no encontrado.', 404);
		return r.rows[0];
	}
	async gastos(f: Filtros): Promise<Gasto[]> {
		const { where, values } = condiciones(f, 'g');
		return (await this.db.query(`SELECT ${gastoCampos} FROM gastos g JOIN categorias c ON c.id=g.categoria_id ${where}
		 ORDER BY g.fecha DESC,g.id DESC LIMIT $${values.length + 1} OFFSET $${values.length + 2}`, [...values, f.limite, f.offset])).rows;
	}
	async guardarGasto(valor: unknown, editar = false): Promise<Gasto> {
		const b = validarGasto(valor), id = editar ? idValido(objeto(valor).id) : undefined;
		await this.db.query('BEGIN');
		try {
			// Serializa una desactivación concurrente. Se permite conservar una
			// categoría inactiva ya asignada, pero nunca asignarla a otro gasto.
			if (editar) {
				const actual = await this.db.query('SELECT categoria_id FROM gastos WHERE id=$1 FOR UPDATE', [id]);
				if (!actual.rows[0]) throw new AppError('Gasto no encontrado.', 404);
			}
			const cat = await this.db.query('SELECT activa FROM categorias WHERE id=$1 FOR SHARE', [b.categoria_id]);
			if (!cat.rows[0]) throw new AppError('Categoría no encontrada.', 400);
			if (!cat.rows[0].activa) {
				const anterior = editar ? await this.db.query('SELECT categoria_id FROM gastos WHERE id=$1', [id]) : null;
				if (anterior?.rows[0]?.categoria_id !== b.categoria_id) throw new AppError('Selecciona una categoría activa.');
			}
			const values: unknown[] = [b.categoria_id,b.descripcion,b.monto,b.fecha,b.pagado_por,b.split_meman,b.split_paya];
			if (editar) values.push(id);
			const r = await this.db.query(editar
				? 'UPDATE gastos SET categoria_id=$1,descripcion=$2,monto=$3,fecha=$4,pagado_por=$5,split_meman=$6,split_paya=$7,updated_at=NOW() WHERE id=$8 RETURNING id'
				: 'INSERT INTO gastos (categoria_id,descripcion,monto,fecha,pagado_por,split_meman,split_paya) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id', values);
			const gasto = await this.gasto(r.rows[0].id);
			await this.db.query('COMMIT');
			return gasto;
		} catch (error) { await this.db.query('ROLLBACK').catch(() => {}); throw error; }
	}
	async eliminarGasto(id: unknown) {
		const r = await this.db.query('DELETE FROM gastos WHERE id=$1 RETURNING id', [idValido(id)]);
		if (!r.rows[0]) throw new AppError('Gasto no encontrado.', 404);
		return r.rows[0] as { id: number };
	}
	async transferencia(id: unknown): Promise<Transferencia> {
		const r = await this.db.query(`SELECT ${pagoCampos} FROM pagos_saldo WHERE id=$1`, [idValido(id)]);
		if (!r.rows[0]) throw new AppError('Transferencia no encontrada.', 404);
		return r.rows[0];
	}
	async transferencias(f: Filtros): Promise<Transferencia[]> {
		const { where, values } = condiciones(f, 'p');
		return (await this.db.query(`SELECT ${pagoCampos} FROM pagos_saldo p ${where} ORDER BY fecha DESC,id DESC
		 LIMIT $${values.length + 1} OFFSET $${values.length + 2}`, [...values, f.limite, f.offset])).rows;
	}
	async guardarTransferencia(valor: unknown, editar = false): Promise<Transferencia> {
		const b = validarTransferencia(valor);
		const values: unknown[] = [b.de_quien,b.a_quien,b.monto,b.fecha,b.descripcion];
		if (editar) values.push(idValido(objeto(valor).id));
		const r = await this.db.query(editar
			? `UPDATE pagos_saldo SET de_quien=$1,a_quien=$2,monto=$3,fecha=$4,descripcion=$5 WHERE id=$6 RETURNING ${pagoCampos}`
			: `INSERT INTO pagos_saldo (de_quien,a_quien,monto,fecha,descripcion) VALUES ($1,$2,$3,$4,$5) RETURNING ${pagoCampos}`, values);
		if (!r.rows[0]) throw new AppError('Transferencia no encontrada.', 404);
		return r.rows[0];
	}
	async eliminarTransferencia(id: unknown) {
		const r = await this.db.query('DELETE FROM pagos_saldo WHERE id=$1 RETURNING id', [idValido(id)]);
		if (!r.rows[0]) throw new AppError('Transferencia no encontrada.', 404);
		return r.rows[0] as { id: number };
	}
	async resumen(mes: string) {
		const f = filtros(new URLSearchParams({ mes: mesValido(mes) }));
		const { where, values } = condiciones(f, 'g');
		const r = await this.db.query<GrupoGasto>(`SELECT monto::text,pagado_por,split_meman::text,count(*)::text AS cantidad
		 FROM gastos g ${where} GROUP BY monto,pagado_por,split_meman`, values);
		return { mes, ...calcularTotales(r.rows) };
	}
	async saldo() {
		// Una sola sentencia = una misma instantánea de gastos y transferencias.
		// Solo se transfieren grupos financieros, sin descripciones ni historial completo.
		const r = await this.db.query<{ gastos: GrupoGasto[]; pagos: GrupoTransferencia[] }>(`SELECT
		 COALESCE((SELECT json_agg(x) FROM (SELECT monto::text,pagado_por,split_meman::text,count(*)::text AS cantidad
		 FROM gastos GROUP BY monto,pagado_por,split_meman) x), '[]'::json) AS gastos,
		 COALESCE((SELECT json_agg(x) FROM (SELECT de_quien,sum(monto)::text AS monto FROM pagos_saldo GROUP BY de_quien) x), '[]'::json) AS pagos`);
		return calcularSaldo(r.rows[0].gastos, r.rows[0].pagos);
	}
	async distribucion(mes: string): Promise<Distribucion[]> {
		const { where, values } = condiciones(filtros(new URLSearchParams({ mes: mesValido(mes) })), 'g');
		return (await this.db.query(`SELECT c.id AS categoria_id,c.nombre,COALESCE(c.icono,'tag') AS icono,
		 COALESCE(c.color,'#0f9d71') AS color,sum(g.monto)::text AS total FROM gastos g JOIN categorias c ON c.id=g.categoria_id
		 ${where} GROUP BY c.id ORDER BY sum(g.monto) DESC,c.id`, values)).rows;
	}
	async evolucion(): Promise<Periodo[]> {
		return (await this.db.query(`SELECT to_char(fecha,'YYYY-MM') AS mes,sum(monto)::text AS total_gastado
		 FROM gastos GROUP BY to_char(fecha,'YYYY-MM') ORDER BY mes DESC`)).rows;
	}
	async periodos(): Promise<string[]> {
		return (await this.db.query(`SELECT DISTINCT to_char(fecha,'YYYY-MM') AS mes FROM
		 (SELECT fecha FROM gastos UNION ALL SELECT fecha FROM pagos_saldo) movimientos ORDER BY mes DESC`)).rows.map(r => r.mes);
	}
	async movimientos(f: Filtros): Promise<Movimiento[]> {
		// CTE independiente por tipo para reutilizar los mismos filtros validados.
		const g = condiciones(f, 'g'), p = condiciones(f, 'p');
		const pWhere = p.where.replace(/\$(\d+)/g, (_, n) => `$${Number(n) + g.values.length}`);
		const values = [...g.values, ...p.values];
		const r = await this.db.query<{ tipo: 'gasto' | 'transferencia'; datos: Gasto | Transferencia }>(`WITH
		 lista_gastos AS (SELECT ${gastoCampos} FROM gastos g JOIN categorias c ON c.id=g.categoria_id ${g.where}),
		 lista_pagos AS (SELECT ${pagoCampos} FROM pagos_saldo p ${pWhere})
		 SELECT tipo,datos FROM (
		 SELECT 'gasto' AS tipo,row_to_json(g) AS datos,g.fecha,g.id FROM lista_gastos g
		 UNION ALL SELECT 'transferencia',row_to_json(p),p.fecha,p.id FROM lista_pagos p
		 ) m ORDER BY fecha DESC,tipo,id DESC LIMIT $${values.length + 1} OFFSET $${values.length + 2}`, [...values,f.limite,f.offset]);
		return r.rows as Movimiento[];
	}
}
