import test from 'node:test';
import assert from 'node:assert/strict';
import { ClienteAuditoria } from './helpers/audit-client.ts';
import { calcularPlantilla, descripcionPlantilla, validarConcepto, validarSeleccion } from '../src/lib/templates.ts';
import { calcularSaldo, calcularTotales } from '../src/lib/finance.ts';
import { AppError } from '../src/lib/errors.ts';
import { describirActividad, valorActividad } from '../src/lib/activity.ts';
import { filtrosActividad } from '../src/lib/validation.ts';

const categoria = { nombre: 'Servicios por unidad', icono: null, color: null };
const concepto = { categoria_id: 1, nombre: 'Unidad A', precio_unitario: '9000.25', orden: 0, activo: true };
const gasto = { categoria_id: 1, descripcion: '2 × Unidad A', monto: '1.00', fecha: '2026-12-10', pagado_por: 'meman', split_meman: '30.25', split_paya: '69.75' };
async function preparar() {
	const db = new ClienteAuditoria(), api = db.api();
	await api.guardarCategoria(categoria);
	await api.guardarConcepto(concepto);
	const vigente = (await api.plantillas())[0];
	const plantilla = { modo: 'actual', revision: vigente.revision, conceptos: [{ concepto_id: 1, cantidad: 2 }] };
	return { db, api, plantilla };
}

test('catálogo genérico incluye solo categorías y conceptos activos, con revisión firmada', async () => {
	const { api } = await preparar();
	await api.guardarCategoria({ ...categoria, nombre: 'Convencional' });
	await api.guardarConcepto({ ...concepto, nombre: 'Inactivo', activo: false });
	const catalogos = await api.plantillas();
	assert.equal(catalogos.length, 2); assert.equal(catalogos[0].conceptos.length, 1); assert.equal(catalogos[1].conceptos.length, 0);
	assert.match(catalogos[0].revision, /^[0-9a-f]{64}$/);
	assert.equal((await api.conceptos(1)).length, 2);
	await api.desactivarCategoria(1);
	assert.deepEqual((await api.plantillas()).map(c => c.categoria_id), [2]);
});

test('conceptos crean, editan, ordenan, desactivan y reactivan con snapshots auditados', async () => {
	const { api, db } = await preparar();
	const creacion = db.eventos.at(-1)!;
	assert.equal(creacion.entidad, 'plantilla_concepto'); assert.equal(creacion.accion, 'create');
	assert.equal(creacion.actor, 'paya'); assert.equal(creacion.origen, 'web'); assert.equal(creacion.datos_anteriores, null);
	assert.ok(creacion.datos_nuevos!.created_at); assert.ok(creacion.datos_nuevos!.updated_at);
	await api.guardarConcepto({ ...concepto, id: 1, nombre: 'Unidad B', precio_unitario: '10000.50', orden: 4, activo: false }, true);
	const cambio = db.eventos.at(-1)!;
	assert.deepEqual(cambio.datos_anteriores, creacion.datos_nuevos);
	assert.equal(cambio.datos_nuevos!.activo, false); assert.equal(cambio.datos_nuevos!.orden, 4);
	assert.match(describirActividad(cambio), /desactivó/);
	await api.guardarConcepto({ ...concepto, id: 1, nombre: 'Unidad B', precio_unitario: '10000.50', orden: 4 }, true);
	assert.match(describirActividad(db.eventos.at(-1)!), /reactivó/);
	const antes = structuredClone(db.filas), eventos = db.eventos.length;
	await api.guardarConcepto({ ...concepto, id: 1, nombre: 'Unidad B', precio_unitario: '10000.50', orden: 4 }, true);
	assert.deepEqual(db.filas, antes); assert.equal(db.eventos.length, eventos);
	assert.ok(db.llamadas.some(c => c.sql.includes('public.plantilla_conceptos') && c.sql.includes('FOR UPDATE')));
});

test('valida nombre, precio, orden, estado y categoría de conceptos', () => {
	for (const cambios of [{ nombre: '' }, { precio_unitario: '0' }, { precio_unitario: '1.001' }, { orden: -1 }, { orden: 0.1 }, { orden: 2147483648 }, { activo: 'true' }, { categoria_id: 0 }]) assert.throws(() => validarConcepto({ ...concepto, ...cambios }));
});

test('cantidades y subtotales exactos, omite ceros y genera descripción editable', () => {
	const fuente = [{ concepto_id: 1, nombre: 'A', precio_unitario: '0.10' }, { concepto_id: 2, nombre: 'B', precio_unitario: '9000.25' }, { concepto_id: 3, nombre: 'C', precio_unitario: '10.00' }];
	const r = calcularPlantilla(validarSeleccion([{ concepto_id: 1, cantidad: 3 }, { concepto_id: 2, cantidad: 2 }, { concepto_id: 3, cantidad: 0 }]), fuente);
	assert.equal(r.monto, '18000.80'); assert.equal(r.detalle[0].subtotal, '0.30'); assert.equal(r.detalle.length, 2);
	assert.equal(descripcionPlantilla(r.detalle), '3 × A, 2 × B');
	assert.throws(() => calcularPlantilla([{ concepto_id: 1, cantidad: 0 }], fuente), /mayor que cero/);
	assert.throws(() => calcularPlantilla([{ concepto_id: 2, cantidad: 10000 }], [{ ...fuente[1], precio_unitario: '9999999999.99' }]), /supera/);
});

test('rechaza negativos, decimales, exceso, duplicados, IDs inválidos y precios manipulados', () => {
	for (const cantidad of [-1, 0.5, 10001, Infinity, NaN, '2', null]) assert.throws(() => validarSeleccion([{ concepto_id: 1, cantidad }]));
	assert.throws(() => validarSeleccion([{ concepto_id: 1, cantidad: 1 }, { concepto_id: 1, cantidad: 0 }]), /repitas/);
	assert.throws(() => validarSeleccion([{ concepto_id: 0, cantidad: 1 }]));
	assert.throws(() => validarSeleccion([{ concepto_id: 1, cantidad: 1, precio_unitario: '0.01' }]), /servidor/);
	assert.throws(() => validarSeleccion([{ concepto_id: 1, cantidad: 1, subtotal: '1.00' }]), /servidor/);
	assert.throws(() => validarSeleccion(Array.from({ length: 101 }, (_, i) => ({ concepto_id: i + 1, cantidad: 1 }))));
});

test('gasto calculado ignora el total cliente y audita un solo movimiento con el detalle persistido', async () => {
	const { api, db, plantilla } = await preparar();
	const r = await api.guardarGasto({ ...gasto, plantilla });
	assert.equal(r.monto, '18000.50'); assert.equal(r.detalle_plantilla!.length, 1);
	assert.equal(r.detalle_plantilla![0].precio_unitario, '9000.25'); assert.equal(r.detalle_plantilla![0].subtotal, '18000.50');
	assert.equal(db.filas.gastos.length, 1); assert.equal(db.eventos.at(-1)!.entidad, 'gasto');
	assert.equal(db.eventos.at(-1)!.actor, 'paya'); assert.equal(r.pagado_por, 'meman');
	assert.deepEqual(db.eventos.at(-1)!.datos_nuevos!.detalle_plantilla, r.detalle_plantilla);
	assert.ok(db.llamadas.some(c => c.sql.includes('FROM plantilla_conceptos') && c.sql.includes('FOR SHARE')));
	const totales = calcularTotales([r]), saldo = calcularSaldo([r], []);
	assert.equal(totales.total_gastado, '18000.50'); assert.equal(totales.responsabilidad_meman, '5445.15'); assert.equal(saldo.saldo_meman, '12555.35');
});

test('categoría con plantilla admite gastos manuales y no guarda detalles recibidos del cliente', async () => {
	const { api } = await preparar();
	assert.equal((await api.guardarGasto({ ...gasto, plantilla: null })).detalle_plantilla, null);
	assert.equal((await api.guardarGasto(gasto)).detalle_plantilla, null);
	await assert.rejects(api.guardarGasto({ ...gasto, detalle_plantilla: [{ concepto_id: 1, cantidad: 2, precio_unitario: '0.01' }] }), /servidor/);
});

test('conceptos ajenos, inactivos o inexistentes nunca crean gasto ni evento', async () => {
	const { api, db, plantilla } = await preparar();
	await api.guardarCategoria({ ...categoria, nombre: 'Otra' });
	await api.guardarConcepto({ ...concepto, categoria_id: 2 });
	await api.guardarConcepto({ ...concepto, activo: false });
	const eventos = db.eventos.length;
	for (const id of [2, 3, 999]) await assert.rejects(api.guardarGasto({ ...gasto, plantilla: { ...plantilla, conceptos: [{ concepto_id: id, cantidad: 1 }] } }), /categoría|disponible/);
	assert.equal(db.filas.gastos.length, 0); assert.equal(db.eventos.length, eventos);
	await assert.rejects(api.guardarConcepto({ ...concepto, id: 1, categoria_id: 2 }, true), /conservar/);
});

test('cambio de precio exige revisión y confirmación nueva, sin guardar ni auditar el intento', async () => {
	const { api, db, plantilla } = await preparar();
	await api.guardarConcepto({ ...concepto, id: 1, precio_unitario: '10000.00' }, true);
	const eventos = db.eventos.length;
	let revision = '';
	await assert.rejects(api.guardarGasto({ ...gasto, plantilla }), error => {
		assert.ok(error instanceof AppError); assert.equal(error.status, 409); assert.equal(error.detalles!.codigo, 'plantilla_actualizada');
		revision = error.detalles!.plantilla.revision; assert.equal(error.detalles!.plantilla.conceptos[0].precio_unitario, '10000.00'); return true;
	});
	assert.equal(db.eventos.length, eventos); assert.equal(db.filas.gastos.length, 0); assert.notEqual(revision, plantilla.revision);
	assert.equal((await api.guardarGasto({ ...gasto, plantilla: { ...plantilla, revision } })).monto, '20000.00');
	await assert.rejects(api.guardarGasto({ ...gasto, plantilla: { ...plantilla, revision: 'inventada' } }), (e: unknown) => e instanceof AppError && e.status === 409);
});

test('precios históricos sobreviven a cambios, desactivación y edición de metadatos', async () => {
	const { api, db, plantilla } = await preparar();
	const original = await api.guardarGasto({ ...gasto, plantilla });
	await api.guardarConcepto({ ...concepto, id: 1, nombre: 'Nuevo nombre', precio_unitario: '20000.00', activo: false }, true);
	await api.desactivarCategoria(1);
	const editado = await api.guardarGasto({ ...gasto, id: original.id, monto: original.monto, fecha: '2027-01-01', descripcion: 'Descripción libre', pagado_por: 'paya' }, true);
	assert.deepEqual(editado.detalle_plantilla, original.detalle_plantilla); assert.equal(editado.monto, original.monto);
	const snapshot = db.eventos.at(-1)!;
	assert.deepEqual(snapshot.datos_anteriores!.detalle_plantilla, original.detalle_plantilla); assert.deepEqual(snapshot.datos_nuevos!.detalle_plantilla, original.detalle_plantilla);
});

test('editar cantidades usa exclusivamente precios históricos persistidos y omite cantidades cero', async () => {
	const { api, db, plantilla } = await preparar();
	const original = await api.guardarGasto({ ...gasto, plantilla });
	await api.guardarConcepto({ ...concepto, id: 1, precio_unitario: '20000.00' }, true);
	const p = { modo: 'historico', conceptos: [{ concepto_id: 1, cantidad: 3 }] };
	const editado = await api.guardarGasto({ ...gasto, id: original.id, plantilla: p }, true);
	assert.equal(editado.monto, '27000.75'); assert.equal(editado.detalle_plantilla![0].precio_unitario, '9000.25');
	await assert.rejects(api.guardarGasto({ ...gasto, id: original.id, plantilla: { ...p, conceptos: [{ concepto_id: 1, cantidad: 3, precio_unitario: '1.00' }] } }, true), /servidor/);
	await assert.rejects(api.guardarGasto({ ...gasto, id: original.id, plantilla: { ...p, conceptos: [{ concepto_id: 999, cantidad: 1 }] } }, true));
	const cantidad = db.eventos.length;
	await api.guardarGasto({ ...gasto, id: original.id, plantilla: p }, true);
	assert.equal(db.eventos.length, cantidad, 'No evento cuando cantidades y metadatos son iguales');
});

test('JSON histórico numérico se conserva intacto para una edición sin cambio de cantidades', async () => {
	const { api, db, plantilla } = await preparar();
	const original = await api.guardarGasto({ ...gasto, plantilla });
	const detalle = [{ concepto_id: 1, nombre: 'Precio antiguo', cantidad: 2, precio_unitario: 3.15, subtotal: 6.3 }];
	db.filas.gastos[0].detalle_plantilla = detalle; db.filas.gastos[0].monto = 6.3;
	const editado = await api.guardarGasto({ ...gasto, id: original.id, plantilla: { modo: 'historico', conceptos: [{ concepto_id: 1, cantidad: 2 }] } }, true);
	assert.deepEqual(editado.detalle_plantilla, detalle); assert.equal(editado.monto, '6.30');
});

test('cambio de categoría y conversión manual requieren intención explícita y eliminan el detalle', async () => {
	const { api, plantilla } = await preparar();
	const original = await api.guardarGasto({ ...gasto, plantilla });
	await api.guardarCategoria({ ...categoria, nombre: 'Convencional' });
	await assert.rejects(api.guardarGasto({ ...gasto, id: original.id, categoria_id: 2 }, true), /Confirma/);
	await assert.rejects(api.guardarGasto({ ...gasto, id: original.id, categoria_id: 2, plantilla: { modo: 'historico', conceptos: [{ concepto_id: 1, cantidad: 1 }] } }, true), /histórico/);
	const manual = await api.guardarGasto({ ...gasto, id: original.id, categoria_id: 2, monto: '123.45', plantilla: null }, true);
	assert.equal(manual.detalle_plantilla, null); assert.equal(manual.monto, '123.45');
	await assert.rejects(api.guardarGasto({ ...gasto, plantilla: { modo: 'historico', conceptos: [{ concepto_id: 1, cantidad: 1 }] } }), /histórico/);
});

for (const caso of ['crear concepto','editar concepto','desactivar concepto','reactivar concepto','crear calculado','editar calculado']) test(`fallo de auditoría revierte ${caso}`, async () => {
	const { api, db, plantilla } = await preparar();
	await api.guardarGasto({ ...gasto, plantilla });
	if (caso === 'reactivar concepto') await api.guardarConcepto({ ...concepto, id: 1, activo: false }, true);
	const antes = structuredClone({ filas: db.filas, eventos: db.eventos }); db.fallaAuditoria = true;
	const operaciones: Record<string, () => Promise<unknown>> = {
		'crear concepto': () => api.guardarConcepto({ ...concepto, nombre: 'Otra' }),
		'editar concepto': () => api.guardarConcepto({ ...concepto, id: 1, precio_unitario: '1.00' }, true),
		'desactivar concepto': () => api.guardarConcepto({ ...concepto, id: 1, activo: false }, true),
		'reactivar concepto': () => api.guardarConcepto({ ...concepto, id: 1, activo: true }, true),
		'crear calculado': () => api.guardarGasto({ ...gasto, plantilla }),
		'editar calculado': () => api.guardarGasto({ ...gasto, id: 1, plantilla: { modo: 'historico', conceptos: [{ concepto_id: 1, cantidad: 3 }] } }, true),
	};
	await assert.rejects(operaciones[caso](), /auditoría/); assert.deepEqual({ filas: db.filas, eventos: db.eventos }, antes); assert.equal(db.llamadas.at(-1)!.sql, 'ROLLBACK');
});

test('fallo principal no genera auditoría, y el historial permite filtrar conceptos', async () => {
	const { api, db } = await preparar(); const antes = db.eventos.length; db.fallaOperacion = true;
	await assert.rejects(api.guardarConcepto({ ...concepto, nombre: 'Otra' })); assert.equal(db.eventos.length, antes);
	const pagina = await api.actividad(filtrosActividad(new URLSearchParams({ entidad: 'plantilla_concepto' })));
	assert.equal(pagina.eventos.length, 1); assert.match(describirActividad(pagina.eventos[0]), /añadió el concepto/);
	assert.match(valorActividad('detalle_plantilla', [{ nombre: 'Unidad', cantidad: 2, precio_unitario: '10', subtotal: '20' }]), /2 × Unidad/);
});

test('el gasto guarda solo cantidades positivas y la edición elimina conceptos llevados a cero', async () => {
	const { api, plantilla } = await preparar();
	await api.guardarConcepto({ ...concepto, nombre: 'Unidad B', precio_unitario: '0.10' });
	const actual = (await api.plantillas())[0];
	const r = await api.guardarGasto({ ...gasto, plantilla: { ...plantilla, revision: actual.revision, conceptos: [{ concepto_id: 1, cantidad: 0 }, { concepto_id: 2, cantidad: 3 }] } });
	assert.equal(r.monto, '0.30'); assert.deepEqual(r.detalle_plantilla!.map(d => d.concepto_id), [2]);
	const dos = await api.guardarGasto({ ...gasto, plantilla: { ...plantilla, revision: actual.revision, conceptos: [{ concepto_id: 1, cantidad: 1 }, { concepto_id: 2, cantidad: 1 }] } });
	const editado = await api.guardarGasto({ ...gasto, id: dos.id, plantilla: { modo: 'historico', conceptos: [{ concepto_id: 1, cantidad: 0 }, { concepto_id: 2, cantidad: 4 }] } }, true);
	assert.equal(editado.monto, '0.40'); assert.deepEqual(editado.detalle_plantilla!.map(d => d.concepto_id), [2]);
});

test('retirar todos los conceptos invalida la revisión y exige elección manual explícita', async () => {
	const { api, db, plantilla } = await preparar();
	await api.guardarConcepto({ ...concepto, id: 1, activo: false }, true);
	const n = db.eventos.length;
	await assert.rejects(api.guardarGasto({ ...gasto, plantilla }), error => {
		assert.ok(error instanceof AppError); assert.equal(error.status, 409); assert.deepEqual(error.detalles!.plantilla.conceptos, []); return true;
	});
	const actual = (await api.plantillas())[0];
	await assert.rejects(api.guardarGasto({ ...gasto, plantilla: { ...plantilla, revision: actual.revision, conceptos: [] } }), /mayor que cero/);
	assert.equal(db.filas.gastos.length, 0); assert.equal(db.eventos.length, n);
	assert.equal((await api.guardarGasto({ ...gasto, plantilla: null })).detalle_plantilla, null);
});

test('sustituir la categoría usa el nuevo catálogo confirmado y audita ambos detalles completos', async () => {
	const { api, db, plantilla } = await preparar();
	const original = await api.guardarGasto({ ...gasto, plantilla });
	await api.guardarCategoria({ ...categoria, nombre: 'Nueva categoría' });
	await api.guardarConcepto({ ...concepto, categoria_id: 2, nombre: 'Unidad nueva', precio_unitario: '1.25' });
	const actual = (await api.plantillas(2))[0];
	const editado = await api.guardarGasto({ ...gasto, id: original.id, categoria_id: 2, plantilla: { modo: 'actual', revision: actual.revision, conceptos: [{ concepto_id: 2, cantidad: 4 }] } }, true);
	assert.equal(editado.monto, '5.00'); assert.equal(editado.detalle_plantilla![0].nombre, 'Unidad nueva');
	assert.deepEqual(db.eventos.at(-1)!.datos_anteriores!.detalle_plantilla, original.detalle_plantilla);
	assert.deepEqual(db.eventos.at(-1)!.datos_nuevos!.detalle_plantilla, editado.detalle_plantilla);
});
