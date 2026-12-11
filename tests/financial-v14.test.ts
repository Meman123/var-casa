import test from 'node:test';
import assert from 'node:assert/strict';
import { repartirPesos, resolverResponsabilidades, calcularSaldo, pesos, porcentajeResponsabilidad } from '../src/lib/finance.ts';
import { validarGasto, validarTransferencia } from '../src/lib/validation.ts';
import { validarConcepto, calcularPlantilla } from '../src/lib/templates.ts';
import { antiguedadTransferencia } from '../src/lib/format.ts';
import { valorActividad } from '../src/lib/activity.ts';
import { ClienteAuditoria } from './helpers/audit-client.ts';
import type { PagadoPor } from '../src/lib/types.ts';

const base = { categoria_id:1,descripcion:'Hogar',monto:'100001',fecha:'2026-12-10',pagado_por:'meman',split_meman:'33',split_paya:'67' };
async function preparar() {
	const db = new ClienteAuditoria(), api = db.api();
	await api.guardarCategoria({nombre:'Hogar'});
	return {db,api};
}

test('resto mayor: 100001 al 33/67 y proporciones extremas', () => {
	assert.deepEqual(repartirPesos(100001n,'33','meman','2026-12-10'),[33000n,67001n]);
	assert.deepEqual(repartirPesos(100001n,'100','paya','2026-12-10'),[100001n,0n]);
	assert.deepEqual(repartirPesos(100001n,'0','meman','2026-12-10'),[0n,100001n]);
	assert.equal(porcentajeResponsabilidad('1','3'),'33.33');
	assert.equal(porcentajeResponsabilidad('0','0'),'0.00');
});

test('los empates favorecen al pagador también al 10%, 12.5% y 30%', () => {
	for (const [total,porcentaje,parte] of [[5n,'10',0n],[4n,'12.50',0n],[5n,'30',1n]] as const) {
		for (const pagado_por of ['meman','paya','conjunto'] as PagadoPor[]) {
			for (const dia of ['10','11']) {
				const favorece=pagado_por==='meman'||(pagado_por==='conjunto'&&dia==='10');
				assert.deepEqual(repartirPesos(total,porcentaje,pagado_por,`2026-12-${dia}`),[parte+(favorece?1n:0n),total-parte-(favorece?1n:0n)]);
			}
		}
	}
});

test('conserva sumas con montos pares, impares y porcentajes precisos; conjunto 50/50 no genera deuda', () => {
	for (const monto of ['1','2','3','99','100','100001','9999999999']) {
		for (const pagado_por of ['meman','paya','conjunto'] as PagadoPor[]) {
			for (const fecha of ['2026-12-10','2026-12-11']) {
				for (const split_meman of ['0','10','12.5','33.33','50','67.89','100']) {
					const gasto={monto,pagado_por,fecha,split_meman,...resolverResponsabilidades({monto,pagado_por,fecha,split_meman})};
					const r=calcularSaldo([gasto],[]);
					assert.equal(pesos(r.responsabilidad_meman)+pesos(r.responsabilidad_paya),BigInt(monto));
					assert.equal(pesos(r.desembolso_meman)+pesos(r.desembolso_paya),BigInt(monto));
					if(pagado_por==='conjunto'&&split_meman==='50') assert.equal(r.saldo_meman,'0.00');
				}
			}
		}
	}
});

test('backend rechaza fracciones en gastos, transferencias, catálogo y snapshots calculados', () => {
	for (const monto of ['0.01','1.50',123.45,'9999999999.99']) {
		assert.throws(()=>validarGasto({...base,monto}),/enteros/);
		assert.throws(()=>validarTransferencia({de_quien:'meman',a_quien:'paya',monto}),/enteros/);
		assert.throws(()=>validarConcepto({categoria_id:1,nombre:'Unidad',precio_unitario:monto}),/enteros/);
		assert.throws(()=>calcularPlantilla([{concepto_id:1,cantidad:2}],[{concepto_id:1,nombre:'Histórico',precio_unitario:monto}]),/enteros/);
	}
	assert.equal(validarGasto({...base,monto:'100001.00',split_meman:'33.33',split_paya:'66.67'}).monto,'100001.00');
});

test('responsabilidades son del servidor y snapshots futuros las incluyen; fallo de auditoría revierte ambos', async () => {
	const {db,api}=await preparar();
	const gasto=await api.guardarGasto({...base,responsabilidad_meman:'1',responsabilidad_paya:'1'});
	assert.equal(gasto.responsabilidad_meman,'33000.00');
	assert.equal(gasto.responsabilidad_paya,'67001.00');
	assert.equal(db.eventos.at(-1)!.datos_nuevos!.responsabilidad_meman,33000);
	assert.match(valorActividad('responsabilidad_paya',67001),/67\.001/);
	const antes=structuredClone({filas:db.filas,eventos:db.eventos});db.fallaAuditoria=true;
	await assert.rejects(api.guardarGasto({...base,id:gasto.id,monto:'200001'},true),/auditoría/);
	assert.deepEqual({filas:db.filas,eventos:db.eventos},antes);
});

test('lecturas y cambios de descripción/categoría conservan responsabilidades resueltas, aun si difieren de la regla actual', async () => {
	const {db,api}=await preparar();
	await api.guardarGasto(base);
	// Simula una responsabilidad histórica válida que no coincide con el nuevo algoritmo.
	db.filas.gastos[0].responsabilidad_meman=33001;db.filas.gastos[0].responsabilidad_paya=67000;
	const historico=structuredClone(db.eventos);
	assert.equal((await api.resumen('2026-12')).responsabilidad_meman,'33001.00');
	assert.equal((await api.saldo()).responsabilidad_meman,'33001.00');
	await api.guardarCategoria({nombre:'Otra'});
	const editado=await api.guardarGasto({...base,id:1,descripcion:'Otro texto',categoria_id:2},true);
	assert.equal(editado.responsabilidad_meman,'33001.00');assert.equal(editado.responsabilidad_paya,'67000.00');
	assert.deepEqual(db.eventos.slice(0,historico.length),historico);
	const n=db.eventos.length;
	await api.guardarGasto({...base,id:1,descripcion:'Otro texto',categoria_id:2},true);
	assert.equal(db.eventos.length,n);
	const financiero=await api.guardarGasto({...base,id:1,descripcion:'Otro texto',categoria_id:2,monto:'100002'},true);
	assert.equal(financiero.responsabilidad_meman,'33001.00');assert.equal(financiero.responsabilidad_paya,'67001.00');
});

test('fecha y pagador son cambios financieros: recalculan empates y pagos conjuntos', async () => {
	const {api}=await preparar();
	const b={...base,monto:'5',pagado_por:'conjunto',split_meman:'10',split_paya:'90'};
	assert.equal((await api.guardarGasto(b)).responsabilidad_meman,'1.00');
	assert.equal((await api.guardarGasto({...b,id:1,fecha:'2026-12-11'},true)).responsabilidad_meman,'0.00');
	assert.equal((await api.resumen('2026-12')).desembolso_meman,'2.00');
	assert.equal((await api.guardarGasto({...b,id:1,fecha:'2026-12-11',pagado_por:'meman'},true)).responsabilidad_meman,'1.00');
});

test('estado de cuenta: ejemplo diciembre/enero, ambas direcciones y un mes vacío con arrastre', async () => {
	const {db,api}=await preparar();
	await api.guardarGasto({...base,monto:'2000000',split_meman:'50',split_paya:'50',fecha:'2025-12-10'});
	await api.guardarGasto({...base,monto:'300000',split_meman:'50',split_paya:'50',fecha:'2026-01-10'});
	await api.guardarGasto({...base,monto:'500000',pagado_por:'paya',split_meman:'50',split_paya:'50',fecha:'2026-01-11'});
	await api.guardarTransferencia({de_quien:'paya',a_quien:'meman',monto:'1000000',fecha:'2026-01-20'});
	const diciembre=await api.estadoCuenta('2025-12');
	assert.equal(diciembre.inicial.saldo_meman,'0.00');assert.equal(diciembre.final.saldo_meman,'1000000.00');
	const enero=await api.estadoCuenta('2026-01');
	assert.equal(enero.inicial.saldo_meman,diciembre.final.saldo_meman);
	assert.equal(enero.periodo.total_gastado,'800000.00');assert.equal(enero.periodo.responsabilidad_paya,'400000.00');
	assert.equal(enero.periodo.desembolso_meman,'300000.00');assert.equal(enero.periodo.desembolso_paya,'500000.00');
	assert.equal(enero.diferencia_gastos,'-100000.00');assert.equal(enero.final.saldo_meman,'-100000.00');
	const febrero=await api.estadoCuenta('2026-02');
	assert.equal(febrero.periodo.total_gastado,'0.00');assert.equal(febrero.final.saldo_meman,enero.final.saldo_meman);
	await api.guardarTransferencia({de_quien:'meman',a_quien:'paya',monto:'40000',fecha:'2026-01-21'});
	const actualizado=await api.estadoCuenta('2026-01');
	assert.equal(actualizado.periodo.transferido_meman,'40000.00');assert.equal(actualizado.periodo.transferido_paya,'1000000.00');
	assert.equal(actualizado.final.saldo_meman,'-60000.00');
	const consulta=db.llamadas.find(c=>c.sql.includes('AS vigente'))!;
	assert.match(consulta.sql,/fecha<=\$2::date/);assert.match(consulta.sql,/fecha<\$1::date/);
	assert.match(consulta.sql,/responsabilidad_meman::text/);assert.doesNotMatch(consulta.sql,/split_meman/);
});

test('corte actual en Bogotá excluye futuros del saldo, mantiene totales mensuales y continuidad', async () => {
	const {db,api}=await preparar();
	await api.guardarGasto({...base,monto:'100',split_meman:'50',split_paya:'50',fecha:'2026-12-01'});
	await api.guardarGasto({...base,monto:'200',split_meman:'50',split_paya:'50',fecha:'2026-12-10'});
	await api.guardarTransferencia({de_quien:'paya',a_quien:'meman',monto:'1000',fecha:'2026-12-31'});
	const antes=await api.estadoCuenta('2026-12',new Date('2026-12-10T04:59:59Z'));
	assert.equal(antes.hasta,'2026-12-09');assert.equal(antes.actual,true);assert.equal(antes.final.saldo_meman,'50.00');
	assert.equal(antes.periodo.total_gastado,'300.00');assert.equal(antes.periodo.transferido_paya,'1000.00');
	const hoy=await api.estadoCuenta('2026-12',new Date('2026-12-10T05:00:00Z'));
	assert.equal(hoy.final.saldo_meman,'150.00');
	const cerrado=await api.estadoCuenta('2026-12',new Date('2027-01-01T05:00:00Z'));
	assert.equal(cerrado.actual,false);assert.equal(cerrado.hasta,'2026-12-31');assert.equal(cerrado.final.saldo_meman,'-850.00');
	assert.equal((await api.estadoCuenta('2027-01',new Date('2027-01-01T05:00:00Z'))).inicial.saldo_meman,cerrado.final.saldo_meman);
	assert.deepEqual(db.llamadas.filter(c=>c.sql.includes('AS vigente'))[0].params,['2026-12-01','2026-12-31','2026-12-09']);
});

test('editar y eliminar gastos y transferencias retroactivamente afecta períodos posteriores sin snapshots mensuales', async () => {
	const {api}=await preparar();
	const b={...base,monto:'101',split_meman:'50',split_paya:'50',fecha:'2026-01-31'};
	await api.guardarGasto(b);
	const p={de_quien:'paya',a_quien:'meman',monto:'20',fecha:'2026-02-01'};
	await api.guardarTransferencia(p);
	assert.equal((await api.estadoCuenta('2026-02')).final.saldo_meman,'30.00');
	await api.guardarGasto({...b,id:1,monto:'201'},true);
	assert.equal((await api.estadoCuenta('2026-02')).inicial.saldo_meman,'100.00');
	assert.equal((await api.estadoCuenta('2026-02')).final.saldo_meman,'80.00');
	await api.guardarTransferencia({...p,id:1,monto:'120'},true);
	assert.equal((await api.estadoCuenta('2026-02')).final.saldo_meman,'-20.00');
	await api.eliminarGasto(1);
	assert.equal((await api.estadoCuenta('2026-02')).final.saldo_meman,'-120.00');
	await api.eliminarTransferencia(1);
	assert.equal((await api.estadoCuenta('2026-03')).final.saldo_meman,'0.00');
});

test('última transferencia: quince fechas calendario inclusivas, cruza año, descarta futuras y desempata por id', async () => {
	const {api,db}=await preparar();
	const ahora=new Date('2027-01-03T05:00:00Z');
	assert.equal(await api.ultimaTransferencia(ahora),null);
	const p={de_quien:'paya',a_quien:'meman',monto:'10',fecha:'2026-12-19'};
	await api.guardarTransferencia(p);
	assert.equal(await api.ultimaTransferencia(ahora),null);
	await api.guardarTransferencia({...p,fecha:'2026-12-20'});
	assert.equal((await api.ultimaTransferencia(ahora))!.id,2);
	await api.guardarTransferencia({...p,fecha:'2027-01-04'});
	assert.equal((await api.ultimaTransferencia(ahora))!.id,2);
	await api.guardarTransferencia({...p,fecha:'2027-01-03'});
	await api.guardarTransferencia({...p,fecha:'2027-01-03',de_quien:'meman',a_quien:'paya'});
	assert.equal((await api.ultimaTransferencia(ahora))!.id,5);
	assert.match(db.llamadas.at(-1)!.sql,/BETWEEN \$1::date-14 AND \$1::date ORDER BY fecha DESC,id DESC/);
	assert.equal(antiguedadTransferencia('2026-12-20',ahora),'hace 14 días');
	assert.equal(antiguedadTransferencia('2027-01-03',ahora),'hoy');
	assert.equal((await api.ultimaTransferencia(new Date('2027-01-03T04:59:59Z')))!.id,2);
});
