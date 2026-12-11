import test from 'node:test';
import assert from 'node:assert/strict';
import { moverMes, rutaRegreso, tipoMovimiento } from '../src/lib/ui.ts';
import { resolverResponsabilidades } from '../src/lib/finance.ts';

test('selector mensual cruza años y respeta los límites de fechas', () => {
	assert.equal(moverMes('2026-12',1),'2027-01');
	assert.equal(moverMes('2026-01',-1),'2025-12');
	assert.equal(moverMes('0001-01',-1),'0001-01');
	assert.equal(moverMes('9999-12',1),'9999-12');
});
test('volver conserva los filtros internos y bloquea destinos externos', () => {
	assert.equal(rutaRegreso('/movimientos?mes=2026-12&tipo=gasto'),'/movimientos?mes=2026-12&tipo=gasto');
	for (const destino of ['https://otro.example','//otro.example','/\\otro.example','/api/logout','/login','javascript:alert(1)']) assert.equal(rutaRegreso(destino),'/');
	assert.equal(rutaRegreso(undefined,'/movimientos'),'/movimientos');
});
test('filtro visual solo permite los tres tipos disponibles', () => {
	assert.equal(tipoMovimiento('gasto'),'gasto');
	assert.equal(tipoMovimiento('transferencia'),'transferencia');
	assert.equal(tipoMovimiento(null),'todos');
	assert.equal(tipoMovimiento('otro'),'todos');
});
test('vista previa precisa usa la regla financiera existente y conserva pesos', () => {
	const preview=resolverResponsabilidades({monto:'123457',split_meman:'33.33',pagado_por:'conjunto',fecha:'2026-12-10'});
	assert.equal(preview.responsabilidad_meman,'41148.00');
	assert.equal(preview.responsabilidad_paya,'82309.00');
});
