import test from 'node:test';
import assert from 'node:assert/strict';
import { describirActividad, diaActividad, fechaActividad, horaActividad, valorActividad } from '../src/lib/activity.ts';
import type { EventoActividad } from '../src/lib/types.ts';
const evento: EventoActividad={id:'9007199254740993',actor:'paya',accion:'update',entidad:'gasto',entidad_id:1,datos_anteriores:{id:1,descripcion:'Mercado',monto:35000},datos_nuevos:{id:1,descripcion:'Mercado',monto:40000},origen:'web',created_at:'2026-12-10T03:15:00.123456Z'};
test('actividad presenta importes anteriores/nuevos y fecha/hora en Bogotá',()=>{
	assert.match(describirActividad(evento),/35\.000,00 a.*40\.000,00/);
	assert.equal(diaActividad(evento.created_at),'2026-12-09');
	assert.match(fechaActividad(evento.created_at),/9.*diciembre.*2026/);
	assert.equal(horaActividad(evento.created_at),'22:15');
	assert.match(valorActividad('monto',50000),/50\.000,00/);
	assert.equal(valorActividad('pagado_por','paya'),'Paula');
});
test('la descripción de transferencia distingue autor de origen y receptor',()=>{
	const texto=describirActividad({...evento,accion:'create',entidad:'transferencia',datos_anteriores:null,datos_nuevos:{de_quien:'meman',a_quien:'paya',monto:'100000.00'}});
	assert.match(texto,/de Meman a Paula/);
	assert.match(texto,/100\.000,00/);
});
test('categorías muestran desactivación, reactivación y cambio de nombre',()=>{
	const categoria={...evento,entidad:'categoria' as const,datos_anteriores:{nombre:'Salud',activa:true},datos_nuevos:{nombre:'Salud',activa:false}};
	assert.match(describirActividad(categoria),/desactivó/);
	assert.match(describirActividad({...categoria,datos_anteriores:{nombre:'Salud',activa:false},datos_nuevos:{nombre:'Salud',activa:true}}),/reactivó/);
	assert.match(describirActividad({...categoria,datos_nuevos:{nombre:'Salud familiar',activa:true}}),/cambió el nombre/);
});
