import test from 'node:test';
import assert from 'node:assert/strict';
import { calcularSaldo, calcularTotales, centavos, decimal, resolverResponsabilidades, type GrupoGasto } from '../src/lib/finance.ts';

const gasto = (pagado_por: GrupoGasto['pagado_por'], split_meman = '50.00', monto = '100000.00', fecha = '2026-12-10'): GrupoGasto => { const base={pagado_por,split_meman,monto,fecha}; return {...base,...resolverResponsabilidades(base)}; };
test('50/50 pagado por Meman: Paula debe la mitad', () => {
	assert.equal(calcularSaldo([gasto('meman')], []).saldo_meman, '50000.00');
});
test('50/50 pagado por Paula: Meman debe la mitad', () => {
	assert.equal(calcularSaldo([gasto('paya')], []).saldo_meman, '-50000.00');
});
test('responsabilidad del 100% independiente de quien paga', () => {
	assert.equal(calcularSaldo([gasto('paya', '100.00')], []).saldo_meman, '-100000.00');
	assert.equal(calcularSaldo([gasto('meman', '0.00')], []).saldo_meman, '100000.00');
	assert.equal(calcularSaldo([gasto('meman', '100.00')], []).saldo_meman, '0.00');
	assert.equal(calcularSaldo([gasto('paya', '0.00')], []).saldo_meman, '0.00');
});
test('división personalizada 30.25 / 69.75', () => {
	const resultado = calcularSaldo([gasto('meman', '30.25')], []);
	assert.equal(resultado.responsabilidad_meman, '30250.00');
	assert.equal(resultado.responsabilidad_paya, '69750.00');
	assert.equal(resultado.saldo_meman, '69750.00');
});
test('pago conjunto desembolsa 50/50; responsabilidad sigue el split', () => {
	assert.equal(calcularSaldo([gasto('conjunto')], []).saldo_meman, '0.00');
	const resultado = calcularSaldo([gasto('conjunto', '80.00')], []);
	assert.equal(resultado.desembolso_meman, '50000.00');
	assert.equal(resultado.desembolso_paya, '50000.00');
	assert.equal(resultado.saldo_meman, '-30000.00');
});
test('transferencia parcial reduce la deuda, sin sumar gastos', () => {
	const resultado = calcularSaldo([gasto('meman')], [{ de_quien: 'paya', monto: '20000.00' }]);
	assert.equal(resultado.saldo_meman, '30000.00');
	assert.equal(resultado.total_gastado, '100000.00');
	assert.equal(resultado.responsabilidad_meman, '50000.00');
});
test('transferencia liquida la deuda en ambas direcciones', () => {
	assert.equal(calcularSaldo([gasto('meman')], [{ de_quien: 'paya', monto: '50000.00' }]).saldo_meman, '0.00');
	assert.equal(calcularSaldo([gasto('paya')], [{ de_quien: 'meman', monto: '50000.00' }]).saldo_meman, '0.00');
});
test('gasto en enero y transferencia en febrero: saldo global y responsabilidades mensuales separados', () => {
	const enero = [{ ...gasto('meman'), fecha: '2026-01-31' }];
	const pagos = [{ de_quien: 'paya' as const, monto: '50000.00', fecha: '2026-02-01' }];
	const global = calcularSaldo(enero, pagos);
	assert.equal(global.saldo_meman, '0.00');
	assert.equal(calcularTotales(enero).responsabilidad_meman, '50000.00');
	assert.equal(calcularTotales([]).total_gastado, '0.00');
});
test('base sin movimientos devuelve todos los importes en cero', () => {
	for (const valor of Object.values(calcularSaldo([], []))) assert.equal(valor, '0.00');
});
test('redondeo por gasto y conservación de pesos', () => {
	const resultado = calcularSaldo([gasto('conjunto', '50.00', '1.00')], []);
	assert.equal(resultado.desembolso_meman, '1.00');
	assert.equal(resultado.desembolso_paya, '0.00');
	assert.equal(resultado.responsabilidad_meman, '1.00');
	assert.equal(resultado.saldo_meman, '0.00');
	const individual = calcularTotales([gasto('meman', '33.33', '5.00'), gasto('meman', '33.33', '5.00')]);
	const agrupado = calcularTotales([{ ...gasto('meman', '33.33', '5.00'), cantidad: '2' }]);
	assert.deepEqual(agrupado, individual);
	assert.equal(individual.responsabilidad_meman, '4.00');
	assert.equal(individual.responsabilidad_paya, '6.00');
});
test('sumas grandes en pesos conservan precisión sin Number', () => {
	const resultado = calcularSaldo([{ ...gasto('meman', '50.00', '9999999999.00'), cantidad: '100000' }], []);
	assert.equal(resultado.total_gastado, '999999999900000.00');
	assert.equal(resultado.responsabilidad_meman, '500000000000000.00');
	assert.equal(decimal(centavos('-123.01')), '-123.01');
});
test('sobrepago invierte el saldo y una transferencia sola nunca crea gastos', () => {
	const resultado = calcularSaldo([gasto('meman')], [{ de_quien: 'paya', monto: '60000.00' }]);
	assert.equal(resultado.saldo_meman, '-10000.00');
	assert.equal(calcularSaldo([], [{ de_quien: 'meman', monto: '10.00' }]).total_gastado, '0.00');
});
