import test from 'node:test';
import assert from 'node:assert/strict';
import type pg from 'pg';
import { Servicios } from '../src/lib/services.ts';
import { filtros } from '../src/lib/validation.ts';

type Llamada = { sql: string; params: unknown[] };
function cliente(responder: (sql: string, params: unknown[]) => unknown[]) {
	const llamadas: Llamada[] = [];
	const db = { async query(sql: string, params: unknown[] = []) {
		llamadas.push({ sql, params });
		if (sql.includes('to_jsonb(registro)') && sql.includes('public.categorias')) return { rows: [{ estado:JSON.stringify({id:1,activa:!llamadas.some(c => c.sql.startsWith('UPDATE categorias'))}) }] };
		return { rows: responder(sql, params) };
	} } as unknown as pg.Client;
	return { api: new Servicios(db, {actor:'meman',origen:'web'}), llamadas };
}
test('el servicio mensual filtra por fecha; el saldo global no acepta un mes', async () => {
	const { api, llamadas } = cliente(sql => sql.includes('AS gastos,')
		? [{ gastos: [{ monto: '100.00', pagado_por: 'meman', fecha:'2026-01-01', responsabilidad_meman:'50.00', responsabilidad_paya:'50.00', cantidad: '1' }], pagos: [{ de_quien: 'paya', monto: '50.00' }] }]
		: [{ monto: '100.00', pagado_por: 'meman', fecha:'2026-01-01', responsabilidad_meman:'50.00', responsabilidad_paya:'50.00', cantidad: '1' }]);
	const resumen = await api.resumen('2026-01');
	assert.equal(resumen.responsabilidad_meman, '50.00');
	assert.deepEqual(llamadas[0].params, ['2026-01-01', '2026-01-31']);
	assert.match(llamadas[0].sql, /g.fecha >= \$1 AND g.fecha <= \$2/);
	assert.doesNotMatch(llamadas[0].sql, /pagos_saldo/);
	assert.equal((await api.saldo()).saldo_meman, '0.00');
	assert.deepEqual(llamadas[1].params, []);
	assert.doesNotMatch(llamadas[1].sql, /WHERE/);
});
test('listado de movimientos parametriza filtros y pagina después de unir tipos', async () => {
	const { api, llamadas } = cliente(() => []);
	await api.movimientos(filtros(new URLSearchParams({ desde: '2026-01-01', hasta: '2026-02-28', pagado_por: 'paya', limite: '25', offset: '50' })));
	assert.deepEqual(llamadas[0].params, ['2026-01-01', '2026-02-28', 'paya', '2026-01-01', '2026-02-28', 'paya', 25, 50]);
	assert.match(llamadas[0].sql, /p.de_quien = \$6/);
	assert.match(llamadas[0].sql, /LIMIT \$7 OFFSET \$8/);
});
test('rechaza entradas de gasto inválidas antes de ejecutar SQL', async () => {
	const { api, llamadas } = cliente(() => []);
	await assert.rejects(api.guardarGasto({ monto: '0.00' }));
	assert.equal(llamadas.length, 0);
});
test('categoría inactiva en gasto nuevo produce rollback y ningún insert', async () => {
	const { api, llamadas } = cliente(sql => sql.startsWith('SELECT activa') ? [{ activa: false }] : []);
	await assert.rejects(api.guardarGasto({ categoria_id: 1, descripcion: 'Mercado', monto: '100.00', fecha: '2026-01-01', pagado_por: 'meman' }), /activa/);
	assert.equal(llamadas.at(-1)!.sql, 'ROLLBACK');
	assert.equal(llamadas.some(c => c.sql.startsWith('INSERT')), false);
});
test('editar un gasto inexistente devuelve 404 y revierte la transacción', async () => {
	const { api, llamadas } = cliente(() => []);
	await assert.rejects(api.guardarGasto({ id: 1, categoria_id: 1, descripcion: 'Mercado', monto: '100.00', fecha: '2026-01-01', pagado_por: 'meman' }, true), (e: unknown) => (e as { status: number }).status === 404);
	assert.equal(llamadas.at(-1)!.sql, 'ROLLBACK');
});
test('desactivar categoría conserva datos; eliminar gasto inexistente devuelve 404', async () => {
	const { api, llamadas } = cliente(sql => sql.startsWith('UPDATE categorias') ? [{ id: 1, activa: false }] : []);
	assert.equal((await api.desactivarCategoria(1)).activa, false);
	assert.ok(llamadas.some(c => /^UPDATE categorias SET activa=FALSE/.test(c.sql)));
	await assert.rejects(api.eliminarGasto(100), (e: unknown) => (e as { status: number }).status === 404);
});
