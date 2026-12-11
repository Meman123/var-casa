import type pg from 'pg';
import { AppError } from './errors.ts';
import { mutacionAuditada } from './audit.ts';
import { calcularSaldo, calcularTotales, resolverResponsabilidades, dinero, pesos, centavos, type GrupoGasto, type GrupoTransferencia } from './finance.ts';
import { fechaHoy } from './format.ts';
import { filtros, idValido, importe, mesValido, objeto, validarBaseGasto, validarCategoria, validarTransferencia } from './validation.ts';
import { calcularPlantilla, fuenteActual, validarConcepto, validarSeleccion } from './templates.ts';
import { revisionPlantilla } from './template-revision.ts';
import type { AlConfirmarMovimiento } from './notifications.ts';
import type { ConceptoPlantilla, DetallePlantilla, PlantillaCategoria, EstadoCuenta } from './types.ts';
import type { Categoria, ContextoOperacion, Distribucion, EventoActividad, Filtros, FiltrosActividad, Gasto, Movimiento, PaginaActividad, Periodo, Transferencia } from './types.ts';

const categoriaCampos = `id, nombre, COALESCE(icono, 'tag') AS icono, COALESCE(color, '#0f9d71') AS color, activa`;
const gastoCampos = `g.id, g.categoria_id, c.nombre AS categoria_nombre, COALESCE(c.icono, 'tag') AS icono,
 COALESCE(c.color, '#0f9d71') AS color, g.descripcion, g.monto::text, to_char(g.fecha, 'YYYY-MM-DD') AS fecha,
 g.pagado_por, g.split_meman::text, g.split_paya::text, g.responsabilidad_meman::text, g.responsabilidad_paya::text, g.detalle_plantilla`;
const pagoCampos = `id, de_quien, a_quien, monto::text, to_char(fecha, 'YYYY-MM-DD') AS fecha, descripcion`;
const grupoCampos = `monto::text,pagado_por,to_char(fecha,'YYYY-MM-DD') AS fecha,responsabilidad_meman::text,responsabilidad_paya::text,count(*)::text AS cantidad`;
const grupoPor = `monto,pagado_por,fecha,responsabilidad_meman,responsabilidad_paya`;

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
	constructor(private db: pg.Client, private contexto?: ContextoOperacion, private secretoPlantillas?: string, private alConfirmar?: AlConfirmarMovimiento) {}
	async conceptos(categoria?: unknown): Promise<ConceptoPlantilla[]> {
		const id = categoria === undefined ? undefined : idValido(categoria);
		return (await this.db.query(`SELECT id,categoria_id,nombre,precio_unitario::text,orden,activo FROM plantilla_conceptos ${id ? 'WHERE categoria_id=$1' : ''} ORDER BY orden,id`, id ? [id] : [])).rows;
	}
	private async catalogo(categoria: number, bloquear = false): Promise<PlantillaCategoria> {
		const conceptos: ConceptoPlantilla[] = (await this.db.query(`SELECT id,categoria_id,nombre,precio_unitario::text,orden,activo FROM plantilla_conceptos WHERE categoria_id=$1 AND activo ORDER BY orden,id${bloquear ? ' FOR SHARE' : ''}`, [categoria])).rows;
		return { categoria_id: categoria, conceptos, revision: await revisionPlantilla(categoria, conceptos, this.secretoPlantillas) };
	}
	async plantillas(categoria?: unknown): Promise<PlantillaCategoria[]> {
		const categorias = await this.categorias(true);
		const id = categoria === undefined ? undefined : idValido(categoria);
		const conceptos = await this.conceptos();
		return Promise.all(categorias.filter(c => id === undefined || c.id === id).map(async c => {
			const activos = conceptos.filter(p => p.categoria_id === c.id && p.activo);
			return { categoria_id: c.id, conceptos: activos, revision: await revisionPlantilla(c.id, activos, this.secretoPlantillas) };
		}));
	}
	async guardarConcepto(valor: unknown, editar = false): Promise<ConceptoPlantilla> {
		const b = validarConcepto(valor), id = editar ? idValido(objeto(valor).id) : undefined;
		return mutacionAuditada(this.db, this.contexto, { entidad: 'plantilla_concepto', accion: editar ? 'update' : 'create', id }, async anterior => {
			if (anterior && anterior.categoria_id !== b.categoria_id) throw new AppError('El concepto debe conservar su categoría.');
			const cat = await this.db.query('SELECT activa FROM categorias WHERE id=$1 FOR SHARE', [b.categoria_id]);
			if (!cat.rows[0]) throw new AppError('Categoría no encontrada.', 400);
			const values: unknown[] = [b.categoria_id,b.nombre,b.precio_unitario,b.orden,b.activo];
			if (editar) values.push(id);
			const r = await this.db.query(editar
				? `UPDATE plantilla_conceptos SET categoria_id=$1,nombre=$2,precio_unitario=$3,orden=$4,activo=$5,updated_at=NOW() WHERE id=$6 AND (categoria_id,nombre,precio_unitario,orden,activo) IS DISTINCT FROM ($1,$2,$3,$4,$5) RETURNING id`
				: 'INSERT INTO plantilla_conceptos (categoria_id,nombre,precio_unitario,orden,activo) VALUES ($1,$2,$3,$4,$5) RETURNING id', values);
			const concepto = (await this.conceptos(b.categoria_id)).find(c => c.id === (r.rows[0]?.id ?? id))!;
			return { id: concepto.id, resultado: concepto };
		});
	}
	async categorias(soloActivas = false): Promise<Categoria[]> {
		return (await this.db.query(`SELECT ${categoriaCampos} FROM categorias ${soloActivas ? 'WHERE activa' : ''} ORDER BY nombre, id`)).rows;
	}
	async guardarCategoria(valor: unknown, editar = false): Promise<Categoria> {
		const b = validarCategoria(valor);
		const id = editar ? idValido(objeto(valor).id) : undefined;
		return mutacionAuditada(this.db, this.contexto, { entidad: 'categoria', accion: editar ? 'update' : 'create', id }, async () => {
			const values: unknown[] = [b.nombre, b.icono, b.color, b.activa];
			if (editar) values.push(id);
			const r = await this.db.query(editar
				? `UPDATE categorias SET nombre=$1, icono=$2, color=$3, activa=$4 WHERE id=$5
				 AND (nombre,icono,color,activa) IS DISTINCT FROM ($1,$2,$3,$4) RETURNING ${categoriaCampos}`
				: `INSERT INTO categorias (nombre,icono,color,activa) VALUES ($1,$2,$3,$4) RETURNING ${categoriaCampos}`, values);
			const categoria: Categoria = r.rows[0] ?? (await this.db.query(`SELECT ${categoriaCampos} FROM categorias WHERE id=$1`, [id])).rows[0];
			return { id: categoria.id, resultado: categoria };
		});
	}
	async desactivarCategoria(valor: unknown): Promise<Categoria> {
		const id = idValido(valor);
		return mutacionAuditada(this.db, this.contexto, { entidad: 'categoria', accion: 'update', id }, async () => {
			const r = await this.db.query(`UPDATE categorias SET activa=FALSE WHERE id=$1 AND activa IS DISTINCT FROM FALSE RETURNING ${categoriaCampos}`, [id]);
			const categoria: Categoria = r.rows[0] ?? (await this.db.query(`SELECT ${categoriaCampos} FROM categorias WHERE id=$1`, [id])).rows[0];
			return { id, resultado: categoria };
		});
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
		const payload = objeto(valor), b = validarBaseGasto(valor), id = editar ? idValido(payload.id) : undefined;
		if (payload.detalle_plantilla != null) throw new AppError('El detalle histórico lo determina el servidor.');
		return mutacionAuditada(this.db, this.contexto, { entidad: 'gasto', accion: editar ? 'update' : 'create', id }, async anterior => {
			// Serializa una desactivación concurrente. Se permite conservar una
			// categoría inactiva ya asignada, pero nunca asignarla a otro gasto.
			const cat = await this.db.query('SELECT activa FROM categorias WHERE id=$1 FOR SHARE', [b.categoria_id]);
			if (!cat.rows[0]) throw new AppError('Categoría no encontrada.', 400);
			if (!cat.rows[0].activa) {
				if (anterior?.categoria_id !== b.categoria_id) throw new AppError('Selecciona una categoría activa.');
			}
			let monto: string, detalle: DetallePlantilla[] | null = null;
			const historico = anterior?.detalle_plantilla as DetallePlantilla[] | null | undefined;
			if (payload.plantilla === undefined && historico) {
				if (anterior!.categoria_id !== b.categoria_id || (payload.monto !== undefined && importe(payload.monto) !== importe(anterior!.monto))) throw new AppError('Confirma el cambio de categoría o la conversión a monto manual.');
				monto = importe(anterior!.monto); detalle = historico;
			} else if (payload.plantilla != null) {
				const p = objeto(payload.plantilla), seleccion = validarSeleccion(p.conceptos);
				if (Object.keys(p).some(k => !['modo','conceptos','revision'].includes(k))) throw new AppError('El servidor determina los precios y el detalle de la plantilla.');
				if (p.modo === 'historico') {
					if (!historico || anterior!.categoria_id !== b.categoria_id) throw new AppError('El detalle histórico no corresponde a este gasto y categoría.');
					const calculo = calcularPlantilla(seleccion, historico);
					const mismos = seleccion.filter(s => s.cantidad > 0);
					if (mismos.length === historico.length && historico.every(d => mismos.some(s => s.concepto_id === d.concepto_id && s.cantidad === d.cantidad))) {
						monto = importe(anterior!.monto); detalle = historico;
					} else { monto = calculo.monto; detalle = calculo.detalle; }
				} else if (p.modo === 'actual') {
					if (!cat.rows[0].activa) throw new AppError('Selecciona una categoría activa.');
					const actual = await this.catalogo(b.categoria_id, true);
					if (typeof p.revision !== 'string' || p.revision !== actual.revision) throw new AppError('La plantilla cambió. Revisa los precios y confirma el nuevo total antes de guardar.', 409, { codigo: 'plantilla_actualizada', plantilla: actual });
					const calculo = calcularPlantilla(seleccion, fuenteActual(actual.conceptos));
					monto = calculo.monto; detalle = calculo.detalle;
				} else throw new AppError('Modo de plantilla inválido.');
			} else { monto = importe(payload.monto); }
			// El snapshot bloqueado es la fuente para detectar cambios financieros.
			// Fecha importa porque determina el desempate de los pagos conjuntos.
			const cambiaFinanzas = !anterior || importe(anterior.monto) !== monto || anterior.fecha !== b.fecha
				|| anterior.pagado_por !== b.pagado_por || centavos(String(anterior.split_meman)) !== centavos(b.split_meman)
				|| centavos(String(anterior.split_paya)) !== centavos(b.split_paya);
			const responsabilidades = cambiaFinanzas ? resolverResponsabilidades({ ...b,monto }) : {
				responsabilidad_meman: String(anterior!.responsabilidad_meman), responsabilidad_paya: String(anterior!.responsabilidad_paya),
			};
			const values: unknown[] = [b.categoria_id,b.descripcion,monto,b.fecha,b.pagado_por,b.split_meman,b.split_paya,detalle === null ? null : JSON.stringify(detalle),responsabilidades.responsabilidad_meman,responsabilidades.responsabilidad_paya];
			if (editar) values.push(id);
			const r = await this.db.query(editar
				? `UPDATE gastos SET categoria_id=$1,descripcion=$2,monto=$3,fecha=$4,pagado_por=$5,split_meman=$6,split_paya=$7,detalle_plantilla=$8::jsonb,responsabilidad_meman=$9,responsabilidad_paya=$10,updated_at=NOW() WHERE id=$11
				 AND (categoria_id,descripcion,monto,fecha,pagado_por,split_meman,split_paya,detalle_plantilla,responsabilidad_meman,responsabilidad_paya) IS DISTINCT FROM ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10) RETURNING id`
				: 'INSERT INTO gastos (categoria_id,descripcion,monto,fecha,pagado_por,split_meman,split_paya,detalle_plantilla,responsabilidad_meman,responsabilidad_paya) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10) RETURNING id', values);
			const gasto = await this.gasto(r.rows[0]?.id ?? id);
			return { id: gasto.id, resultado: gasto };
		}, this.alConfirmar);
	}
	async eliminarGasto(valor: unknown) {
		const id = idValido(valor);
		return mutacionAuditada(this.db, this.contexto, { entidad: 'gasto', accion: 'delete', id }, async () => {
			const r = await this.db.query('DELETE FROM gastos WHERE id=$1 RETURNING id', [id]);
			if (!r.rows[0]) throw new AppError('Gasto no encontrado.', 404);
			return { id, resultado: r.rows[0] as { id: number } };
		}, this.alConfirmar);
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
		const id = editar ? idValido(objeto(valor).id) : undefined;
		return mutacionAuditada(this.db, this.contexto, { entidad: 'transferencia', accion: editar ? 'update' : 'create', id }, async () => {
			const values: unknown[] = [b.de_quien,b.a_quien,b.monto,b.fecha,b.descripcion];
			if (editar) values.push(id);
			const r = await this.db.query(editar
				? `UPDATE pagos_saldo SET de_quien=$1,a_quien=$2,monto=$3,fecha=$4,descripcion=$5 WHERE id=$6
				 AND (de_quien,a_quien,monto,fecha,descripcion) IS DISTINCT FROM ($1,$2,$3,$4,$5) RETURNING ${pagoCampos}`
				: `INSERT INTO pagos_saldo (de_quien,a_quien,monto,fecha,descripcion) VALUES ($1,$2,$3,$4,$5) RETURNING ${pagoCampos}`, values);
			const transferencia: Transferencia = r.rows[0] ?? await this.transferencia(id);
			return { id: transferencia.id, resultado: transferencia };
		}, this.alConfirmar);
	}
	async eliminarTransferencia(valor: unknown) {
		const id = idValido(valor);
		return mutacionAuditada(this.db, this.contexto, { entidad: 'transferencia', accion: 'delete', id }, async () => {
			const r = await this.db.query('DELETE FROM pagos_saldo WHERE id=$1 RETURNING id', [id]);
			if (!r.rows[0]) throw new AppError('Transferencia no encontrada.', 404);
			return { id, resultado: r.rows[0] as { id: number } };
		}, this.alConfirmar);
	}
	async actividad(f: FiltrosActividad): Promise<PaginaActividad> {
		const partes: string[] = [], values: unknown[] = [];
		for (const campo of ['actor','accion','entidad'] as const) if (f[campo]) { values.push(f[campo]); partes.push(`${campo}=$${values.length}`); }
		const where = partes.length ? `WHERE ${partes.join(' AND ')}` : '';
		const r = await this.db.query<EventoActividad>(`SELECT id::text,actor,accion,entidad,entidad_id,datos_anteriores,datos_nuevos,origen,
		 CASE WHEN entidad='plantilla_concepto' THEN (SELECT nombre FROM categorias WHERE id=COALESCE(a.datos_nuevos->>'categoria_id',a.datos_anteriores->>'categoria_id')::integer) END AS categoria_nombre,
		 to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at
		 FROM public.audit_log a ${where} ORDER BY a.created_at DESC,a.id DESC LIMIT $${values.length+1} OFFSET $${values.length+2}`, [...values,f.limite+1,f.offset]);
		return { eventos: r.rows.slice(0,f.limite), hay_mas: r.rows.length>f.limite, limite:f.limite, offset:f.offset };
	}
	async resumen(mes: string) {
		const f = filtros(new URLSearchParams({ mes: mesValido(mes) }));
		const { where, values } = condiciones(f, 'g');
		const r = await this.db.query<GrupoGasto>(`SELECT ${grupoCampos}
		 FROM gastos g ${where} GROUP BY ${grupoPor}`, values);
		return { mes, ...calcularTotales(r.rows) };
	}
	async saldo() {
		// Una sola sentencia = una misma instantánea de gastos y transferencias.
		// Solo se transfieren grupos financieros, sin descripciones ni historial completo.
		const r = await this.db.query<{ gastos: GrupoGasto[]; pagos: GrupoTransferencia[] }>(`SELECT
		 COALESCE((SELECT json_agg(x) FROM (SELECT ${grupoCampos}
		 FROM gastos GROUP BY ${grupoPor}) x), '[]'::json) AS gastos,
		 COALESCE((SELECT json_agg(x) FROM (SELECT de_quien,sum(monto)::text AS monto FROM pagos_saldo GROUP BY de_quien) x), '[]'::json) AS pagos`);
		return calcularSaldo(r.rows[0].gastos, r.rows[0].pagos);
	}
	async ultimaTransferencia(ahora = new Date()): Promise<Transferencia | null> {
		// Quince fechas calendario: hoy y los catorce días anteriores; nunca futuras.
		return (await this.db.query(`SELECT ${pagoCampos} FROM pagos_saldo
		 WHERE fecha BETWEEN $1::date-14 AND $1::date ORDER BY fecha DESC,id DESC LIMIT 1`, [fechaHoy(ahora)])).rows[0] ?? null;
	}
	async estadoCuenta(mes: string, ahora = new Date()): Promise<EstadoCuenta> {
		const f = filtros(new URLSearchParams({ mes: mesValido(mes) })), hoy = fechaHoy(ahora);
		const actual = mes === hoy.slice(0,7), hasta = actual ? hoy : f.hasta!;
		// Una única instantánea; categorías, paginación y mes de sesión no intervienen.
		const r = await this.db.query<{ gastos: (GrupoGasto & { tramo: string; vigente: boolean })[]; pagos: (GrupoTransferencia & { tramo: string; vigente: boolean })[] }>(`SELECT
		 COALESCE((SELECT json_agg(x) FROM (SELECT ${grupoCampos},CASE WHEN fecha<$1::date THEN 'inicial' ELSE 'periodo' END AS tramo,fecha<=$3::date AS vigente
		 FROM gastos WHERE fecha<=$2::date GROUP BY ${grupoPor}) x),'[]'::json) AS gastos,
		 COALESCE((SELECT json_agg(x) FROM (SELECT de_quien,sum(monto)::text AS monto,CASE WHEN fecha<$1::date THEN 'inicial' ELSE 'periodo' END AS tramo,fecha<=$3::date AS vigente
		 FROM pagos_saldo WHERE fecha<=$2::date GROUP BY de_quien,CASE WHEN fecha<$1::date THEN 'inicial' ELSE 'periodo' END,fecha<=$3::date) x),'[]'::json) AS pagos`, [f.desde,f.hasta,hasta]);
		const { gastos,pagos } = r.rows[0];
		const inicial = calcularSaldo(gastos.filter(g => g.tramo === 'inicial'),pagos.filter(p => p.tramo === 'inicial'));
		const periodo = calcularSaldo(gastos.filter(g => g.tramo === 'periodo'),pagos.filter(p => p.tramo === 'periodo'));
		return { mes,hasta,actual,inicial,periodo,final: calcularSaldo(gastos.filter(g => g.vigente),pagos.filter(p => p.vigente)),diferencia_gastos: dinero(pesos(periodo.desembolso_meman)-pesos(periodo.responsabilidad_meman)) };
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
