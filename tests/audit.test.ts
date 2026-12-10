import test from 'node:test';
import assert from 'node:assert/strict';
import { ClienteAuditoria } from './helpers/audit-client.ts';
import { filtrosActividad } from '../src/lib/validation.ts';
const categoria={nombre:'Mercado',icono:null,color:null};
const gasto={categoria_id:1,descripcion:'Mercado de la semana',monto:'100.00',fecha:'2026-12-10',pagado_por:'meman',split_meman:'30.00',split_paya:'70.00'};
const pago={de_quien:'meman',a_quien:'paya',monto:'25.00',fecha:'2026-12-10',descripcion:'Abono'};
async function preparar(){const db=new ClienteAuditoria();const api=db.api();await api.guardarCategoria(categoria);return{db,api};}

test('crea las tres entidades con estados completos persistidos, autor distinto del pagador y origen servidor',async()=>{
	const {db,api}=await preparar();
	await api.guardarGasto({...gasto,actor:'meman',origen:'telegram',password:'no-debe-guardarse'});
	await api.guardarTransferencia(pago);
	assert.equal(db.eventos.length,3);
	for(const evento of db.eventos){assert.equal(evento.actor,'paya');assert.equal(evento.origen,'web');assert.equal(evento.accion,'create');assert.equal(evento.datos_anteriores,null);assert.ok(evento.datos_nuevos?.created_at);assert.equal(evento.entidad_id,1);}
	assert.equal(db.eventos[0].datos_nuevos!.icono,null,'No almacenar el fallback visual tag como si fuera persistido');
	assert.equal(db.eventos[1].datos_nuevos!.pagado_por,'meman');
	assert.equal(db.eventos[1].datos_nuevos!.split_meman,30);
	assert.ok(db.eventos[1].datos_nuevos!.updated_at);
	assert.ok(!JSON.stringify(db.eventos).includes('no-debe-guardarse'));
	assert.deepEqual(db.eventos[1].datos_nuevos,db.filas.gastos[0]);
	const insert=db.llamadas.find(c=>c.sql.startsWith('INSERT INTO public.audit_log'))!;
	assert.equal(typeof insert.params[5],'string','El JSONB viaja directamente como JSON textual');
});
test('actualiza gasto, transferencia y categoría preservando ambos estados y bloqueo de fila',async()=>{
	const {db,api}=await preparar();await api.guardarGasto(gasto);await api.guardarTransferencia(pago);
	const antes=structuredClone(db.filas);
	await api.guardarGasto({...gasto,id:1,monto:'120.00'},true);
	await api.guardarTransferencia({...pago,id:1,monto:'30.00'},true);
	await api.guardarCategoria({...categoria,id:1,nombre:'Mercado y aseo'},true);
	for(const evento of db.eventos.slice(-3)){assert.equal(evento.accion,'update');const tabla=evento.entidad==='gasto'?'gastos':evento.entidad==='transferencia'?'pagos_saldo':'categorias';assert.deepEqual(evento.datos_anteriores,antes[tabla][0]);assert.deepEqual(evento.datos_nuevos,db.filas[tabla][0]);}
	assert.equal(db.llamadas.filter(c=>c.sql.includes('FOR UPDATE')).length,3);
});
test('elimina gastos y transferencias con snapshot anterior completo y nuevo nulo',async()=>{
	const {db,api}=await preparar();await api.guardarGasto(gasto);await api.guardarTransferencia(pago);
	const antes=structuredClone(db.filas);
	await api.eliminarGasto(1);await api.eliminarTransferencia(1);
	for(const evento of db.eventos.slice(-2)){assert.equal(evento.accion,'delete');assert.equal(evento.datos_nuevos,null);assert.deepEqual(evento.datos_anteriores,antes[evento.entidad==='gasto'?'gastos':'pagos_saldo'][0]);}
	assert.equal(db.filas.gastos.length,0);assert.equal(db.filas.pagos_saldo.length,0);
});
test('desactivar es update y no borra la categoría ni sus gastos; repetir no crea eventos',async()=>{
	const {db,api}=await preparar();await api.guardarGasto(gasto);
	await api.desactivarCategoria(1);
	const evento=db.eventos.at(-1)!;
	assert.equal(evento.accion,'update');assert.equal(evento.datos_anteriores!.activa,true);assert.equal(evento.datos_nuevos!.activa,false);
	const cantidad=db.eventos.length;await api.desactivarCategoria(1);
	assert.equal(db.eventos.length,cantidad);assert.equal(db.filas.categorias.length,1);assert.equal(db.filas.gastos.length,1);
});
test('una edición idéntica no escribe timestamps ni crea auditoría en ninguna entidad',async()=>{
	const {db,api}=await preparar();await api.guardarGasto(gasto);await api.guardarTransferencia(pago);
	const antes=structuredClone(db.filas), cantidad=db.eventos.length;
	await api.guardarGasto({...gasto,id:1},true);await api.guardarTransferencia({...pago,id:1},true);await api.guardarCategoria({...categoria,id:1},true);
	assert.equal(db.eventos.length,cantidad);assert.deepEqual(db.filas,antes);
	assert.ok(db.llamadas.filter(c=>c.sql.startsWith('UPDATE')).every(c=>c.sql.includes('IS DISTINCT FROM')));
});
for(const operacion of ['crear categoría','crear gasto','crear transferencia','editar categoría','editar gasto','editar transferencia','eliminar gasto','eliminar transferencia','desactivar categoría']) {
	test(`fallo de auditoría revierte ${operacion} en la misma transacción`,async()=>{
		const {db,api}=await preparar();await api.guardarGasto(gasto);await api.guardarTransferencia(pago);
		const antes=structuredClone({filas:db.filas,eventos:db.eventos});db.fallaAuditoria=true;
		const operaciones: Record<string,()=>Promise<unknown>>={
			'crear categoría':()=>api.guardarCategoria({...categoria,nombre:'Otra'}),'crear gasto':()=>api.guardarGasto(gasto),'crear transferencia':()=>api.guardarTransferencia(pago),
			'editar categoría':()=>api.guardarCategoria({...categoria,id:1,nombre:'Otra'},true),'editar gasto':()=>api.guardarGasto({...gasto,id:1,monto:'120.00'},true),'editar transferencia':()=>api.guardarTransferencia({...pago,id:1,monto:'30.00'},true),
			'eliminar gasto':()=>api.eliminarGasto(1),'eliminar transferencia':()=>api.eliminarTransferencia(1),'desactivar categoría':()=>api.desactivarCategoria(1),
		};
		await assert.rejects(operaciones[operacion](),/auditoría/);
		assert.deepEqual({filas:db.filas,eventos:db.eventos},antes);assert.equal(db.llamadas.at(-1)!.sql,'ROLLBACK');
	});
}
test('una operación fallida o registro inexistente no genera evento',async()=>{
	const {db,api}=await preparar(), cantidad=db.eventos.length;
	db.fallaOperacion=true;await assert.rejects(api.guardarGasto(gasto),/operación/);
	assert.equal(db.eventos.length,cantidad);assert.equal(db.filas.gastos.length,0);
	db.fallaOperacion=false;await assert.rejects(api.eliminarTransferencia(999),(e:unknown)=>(e as{status:number}).status===404);
	assert.equal(db.eventos.length,cantidad);
});
test('una instancia de lectura no puede mutar sin contexto autenticado',async()=>{
	const db=new ClienteAuditoria();
	const { Servicios }=await import('../src/lib/services.ts');
	const api=new Servicios(db as never);
	await assert.rejects(api.guardarCategoria(categoria),(e:unknown)=>(e as{status:number}).status===401);assert.equal(db.llamadas.length,0);
});
test('historial pagina, filtra con parámetros y conserva BIGINT como texto',async()=>{
	const {db,api}=await preparar();
	for(let i=0;i<4;i++)await api.guardarGasto(gasto);
	db.eventos[1].id='9007199254740993';
	const pagina=await api.actividad(filtrosActividad(new URLSearchParams({actor:'paya',accion:'create',entidad:'gasto',limite:'2',offset:'1'})));
	assert.equal(pagina.eventos.length,2);assert.equal(pagina.hay_mas,true);assert.ok(pagina.eventos.every(e=>e.actor==='paya'&&e.entidad==='gasto'));
	const llamada=db.llamadas.at(-1)!;
	assert.deepEqual(llamada.params,['paya','create','gasto',3,1]);assert.match(llamada.sql,/ORDER BY a.created_at DESC,a.id DESC/);
	assert.equal(db.eventos[1].id,'9007199254740993');
});
test('rechaza filtros y paginación inválidos antes de consultar',()=>{
	const invalidos: Record<string,string>[]=[{actor:'admin'},{accion:'truncate'},{entidad:'audit_log'},{limite:'101'},{offset:'-1'},{limite:'2.5'},{actor:'paya OR 1=1'}];
	for(const valores of invalidos)assert.throws(()=>filtrosActividad(new URLSearchParams(valores)));
	assert.deepEqual(filtrosActividad(new URLSearchParams()),{actor:undefined,accion:undefined,entidad:undefined,limite:25,offset:0});
});
