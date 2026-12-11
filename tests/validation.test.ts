import test from 'node:test';
import assert from 'node:assert/strict';
import { validarGasto, validarTransferencia, validarCategoria, filtros, fechaValida, idValido } from '../src/lib/validation.ts';
import { fechaHoy, formatearMonto } from '../src/lib/format.ts';

const base = { categoria_id: 1, descripcion: 'Mercado', monto: '101.00', fecha: '2026-12-09', pagado_por: 'meman' };
test('valida y normaliza importes y splits de gastos', () => {
	assert.equal(validarGasto(base).split_paya, '50.00');
	assert.equal(validarGasto({ ...base, split_meman: '33.33' }).split_paya, '66.67');
	for (const monto of ['0', '-1', '1.01', '0.99', '1.001', 'NaN', 'Infinity', '10000000000.00', null, true]) assert.throws(() => validarGasto({ ...base, monto }));
	assert.throws(() => validarGasto({ ...base, split_meman: 60, split_paya: 50 }));
	assert.throws(() => validarGasto({ ...base, pagado_por: 'otro' }));
	assert.throws(() => validarGasto({ ...base, descripcion: ' ' }));
});
test('transferencias requieren personas distintas, fecha e importe válidos', () => {
	assert.throws(() => validarTransferencia({ ...base, de_quien: 'meman', a_quien: 'meman' }));
	const pago = validarTransferencia({ ...base, de_quien: 'meman', a_quien: 'paya' });
	assert.equal(pago.descripcion, 'Mercado');
	assert.equal(pago.monto, '101.00');
});
test('fechas reales, año bisiesto y límites de mes', () => {
	assert.equal(fechaValida('2024-02-29'), '2024-02-29');
	for (const fecha of ['2026-02-29', '2026-04-31', '2026-13-01', '2026-1-01', '0000-01-01']) assert.throws(() => fechaValida(fecha));
	assert.equal(filtros(new URLSearchParams({ mes: '2024-02' })).hasta, '2024-02-29');
	assert.equal(filtros(new URLSearchParams({ mes: '2026-12' })).hasta, '2026-12-31');
	assert.throws(() => filtros(new URLSearchParams({ desde: '2026-12-10', hasta: '2026-12-09' })));
	assert.throws(() => filtros(new URLSearchParams({ limite: '201' })));
});
test('fecha funcional usa Bogotá aunque el proceso esté en otra zona', () => {
	assert.equal(fechaHoy(new Date('2026-12-10T04:59:00Z')), '2026-12-09');
	assert.equal(fechaHoy(new Date('2026-12-10T05:00:00Z')), '2026-12-10');
});
test('formato COP sin decimales conserva pesos por encima de Number.MAX_SAFE_INTEGER', () => {
	assert.match(formatearMonto('999999999999999000.00'), /999\.999\.999\.999\.999\.000$/);
	assert.match(formatearMonto('-123.00'), /-.*123$/);
});
test('categorías aceptan nulos y rechazan estilos o IDs arbitrarios', () => {
	assert.equal(validarCategoria({ nombre: 'Salud', color: null }).color, null);
	assert.throws(() => validarCategoria({ nombre: 'Salud', color: 'red;background:url(x)' }));
	assert.throws(() => validarCategoria({ nombre: 'Salud', activa: 'false' }));
	for (const id of ['1 OR 1=1', '-1', '1.5', null, '2147483648']) assert.throws(() => idValido(id));
});
