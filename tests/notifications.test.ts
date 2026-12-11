import test from 'node:test';
import assert from 'node:assert/strict';
import { ClienteAuditoria } from './helpers/audit-client.ts';
import { programarNotificacion, type EventoNotificacion } from '../src/lib/notifications.ts';

// Exclusivamente fixtures: nunca se envían peticiones a n8n ni a producción.
const secretos={VAR_CASA_WEBHOOK_URL:'https://webhook.example.test/privado',VAR_CASA_WEBHOOK_SECRET:'secreto-exclusivo-de-prueba'};
const gasto={categoria_id:1,descripcion:'Conceptos seleccionados',monto:'27000.00',fecha:'2026-12-10',pagado_por:'meman',split_meman:'50.00',split_paya:'50.00'};
const pago={de_quien:'meman',a_quien:'paya',monto:'100.00',fecha:'2026-12-10',descripcion:'Abono'};
const avisos: unknown[][]=[];
function segundoPlano() {
	const tareas:Promise<unknown>[]=[];
	return {tareas,waitUntil(tarea:Promise<unknown>){tareas.push(tarea);}};
}
function receptor() {
	const peticiones:{url: string; opciones:RequestInit; evento:EventoNotificacion}[]=[];
	const enviar:typeof fetch=async(url,opciones)=>{peticiones.push({url:String(url),opciones:opciones!,evento:JSON.parse(String(opciones!.body))});return new Response(null,{status:204});};
	return{peticiones,enviar};
}
async function preparar() {
	const db=new ClienteAuditoria(), fondo=segundoPlano(), destino=receptor();
	const api=db.api({actor:'paya',origen:'web'},evento=>{
		assert.equal(db.llamadas.at(-1)!.sql,'COMMIT','Se entrega solo después de resolver COMMIT');
		programarNotificacion(evento,secretos,fondo,destino.enviar);
	});
	await api.guardarCategoria({nombre:'Categoría original'});
	return{db,api,fondo,...destino};
}
test.beforeEach(()=>{avisos.length=0;});
test('los seis eventos financieros emiten una petición cada uno, con los snapshots reales y actor de sesión',async()=>{
	const {db,api,fondo,peticiones}=await preparar();
	await api.guardarGasto({...gasto,actor:'meman',origen:'telegram'});
	await api.guardarGasto({...gasto,id:1,monto:'28000.00'},true);
	await api.eliminarGasto(1);
	await api.guardarTransferencia(pago);
	await api.guardarTransferencia({...pago,id:1,monto:'50.00'},true);
	await api.eliminarTransferencia(1);
	await Promise.all(fondo.tareas);
	assert.equal(peticiones.length,6); assert.equal(fondo.tareas.length,6);
	assert.deepEqual(peticiones.map(p=>[p.evento.entidad,p.evento.accion]),[['gasto','create'],['gasto','update'],['gasto','delete'],['transferencia','create'],['transferencia','update'],['transferencia','delete']]);
	for(const [i,peticion] of peticiones.entries()) {
		const original=db.eventos[i+1], evento=peticion.evento;
		assert.equal(evento.event_id,original.id); assert.equal(typeof evento.event_id,'string');
		assert.equal(evento.entidad_id,original.entidad_id); assert.equal(evento.actor,'paya'); assert.equal(evento.origen,'web');
		assert.deepEqual(evento.datos_anteriores,original.datos_anteriores); assert.deepEqual(evento.datos_nuevos,original.datos_nuevos);
		assert.equal(evento.created_at,original.created_at); assert.ok(Number.isFinite(Date.parse(evento.created_at)));
		assert.equal(peticion.url,secretos.VAR_CASA_WEBHOOK_URL); assert.equal(peticion.opciones.method,'POST'); assert.equal(peticion.opciones.redirect,'error');
		const headers=new Headers(peticion.opciones.headers);
		assert.equal(headers.get('Content-Type'),'application/json'); assert.equal(headers.get('X-Var-Casa-Secret'),secretos.VAR_CASA_WEBHOOK_SECRET);
		if(evento.entidad==='gasto')assert.deepEqual(evento.contexto,{categoria_nombre:'Categoría original'});
		else {assert.deepEqual(evento.contexto,{});assert.equal((evento.datos_nuevos??evento.datos_anteriores)!.de_quien,'meman');}
	}
	assert.equal(peticiones[0].evento.datos_nuevos!.pagado_por,'meman','El autor Paula es independiente del pagador Meman');
	assert.equal(peticiones[0].evento.datos_anteriores,null); assert.equal(peticiones[2].evento.datos_nuevos,null);
});

test('categoría cambiada y eliminación conservan los nombres correctos; incluye detalle de plantilla',async()=>{
	const {db,api,fondo,peticiones}=await preparar();
	await api.guardarConcepto({categoria_id:1,nombre:'Unidad histórica',precio_unitario:'9000.00'});
	const plantilla=(await api.plantillas())[0];
	const original=await api.guardarGasto({...gasto,plantilla:{modo:'actual',revision:plantilla.revision,conceptos:[{concepto_id:1,cantidad:3}]}});
	assert.deepEqual(peticiones[0].evento.datos_nuevos!.detalle_plantilla,original.detalle_plantilla);
	await api.guardarCategoria({nombre:'Categoría nueva'});
	await api.guardarGasto({...gasto,id:1,categoria_id:2,plantilla:null},true);
	assert.deepEqual(peticiones[1].evento.contexto,{categoria_nombre:'Categoría nueva',categoria_anterior_nombre:'Categoría original'});
	assert.deepEqual(peticiones[1].evento.datos_anteriores!.detalle_plantilla,original.detalle_plantilla);
	await api.eliminarGasto(1); await Promise.all(fondo.tareas);
	assert.deepEqual(peticiones[2].evento.contexto,{categoria_nombre:'Categoría nueva'});
	const sql=db.llamadas.find(c=>c.sql.startsWith('INSERT INTO public.audit_log')&&c.sql.includes('RETURNING'))!.sql;
	assert.match(sql,/id::text AS event_id/); assert.match(sql,/AT TIME ZONE 'UTC'/); assert.match(sql,/categoria_anterior_nombre/);
});

test('sin notificaciones para categorías, conceptos, consultas o actualizaciones sin cambios',async()=>{
	const {api,fondo,peticiones}=await preparar();
	await api.guardarCategoria({id:1,nombre:'Otro nombre'},true);
	await api.guardarConcepto({categoria_id:1,nombre:'Unidad',precio_unitario:'100.00'});
	await api.guardarConcepto({id:1,categoria_id:1,nombre:'Unidad',precio_unitario:'100.00',activo:false},true);
	await api.categorias(); await api.conceptos();
	assert.equal(peticiones.length,0);
	await api.guardarGasto(gasto); await api.guardarTransferencia(pago);
	await api.guardarGasto({...gasto,id:1},true); await api.guardarTransferencia({...pago,id:1},true);
	await Promise.all(fondo.tareas); assert.equal(peticiones.length,2);
});

for(const fallo of ['operacion','auditoria','commit']) test(`no emite notificación si falla ${fallo}`,async()=>{
	const {db,api,peticiones,fondo}=await preparar();
	if(fallo==='operacion')db.fallaOperacion=true;
	if(fallo==='auditoria')db.fallaAuditoria=true;
	if(fallo==='commit')db.fallaCommit=true;
	await assert.rejects(api.guardarGasto(gasto));
	assert.equal(db.llamadas.at(-1)!.sql,'ROLLBACK');assert.equal(peticiones.length,0);assert.equal(fondo.tareas.length,0);
	assert.equal(db.filas.gastos.length,0);
});

test('el webhook pendiente no bloquea el resultado financiero',async()=>{
	const db=new ClienteAuditoria(), fondo=segundoPlano(); let resolver!:(r:Response)=>void;
	const enviar:typeof fetch=async()=>new Promise<Response>(resolve=>{resolver=resolve;});
	const api=db.api(undefined,evento=>programarNotificacion(evento,secretos,fondo,enviar));
	await api.guardarCategoria({nombre:'Categoría'});
	const guardado=await api.guardarGasto(gasto);
	assert.equal(guardado.id,1); assert.equal(fondo.tareas.length,1); assert.equal(db.llamadas.at(-1)!.sql,'COMMIT');
	resolver(new Response(null,{status:204})); await Promise.all(fondo.tareas);
});

test('HTTP erróneo, timeout y errores de red no revierten gastos ni filtran datos en logs',async(t)=>{
	t.mock.method(console,'warn',(...args:unknown[])=>{avisos.push(args);});
	for(const fallo of ['http','timeout','red']) {
		const db=new ClienteAuditoria(),fondo=segundoPlano();
		const enviar:typeof fetch=async(_url,opciones)=>{
			assert.ok(opciones!.signal); assert.equal(opciones!.redirect,'error');
			if(fallo==='http')return new Response('respuesta privada',{status:503});
			throw fallo==='timeout'?new DOMException('privado','TimeoutError'):new Error(`${secretos.VAR_CASA_WEBHOOK_URL} ${secretos.VAR_CASA_WEBHOOK_SECRET} información financiera`);
		};
		const api=db.api(undefined,evento=>programarNotificacion(evento,secretos,fondo,enviar));
		await api.guardarCategoria({nombre:'Categoría'}); const guardado=await api.guardarGasto(gasto); await Promise.all(fondo.tareas);
		assert.equal(guardado.id,1); assert.equal(db.filas.gastos.length,1); assert.equal(db.eventos.length,2); assert.equal(db.llamadas.at(-1)!.sql,'COMMIT');
	}
	assert.equal(avisos.length,3); const texto=JSON.stringify(avisos);
	for(const privado of [secretos.VAR_CASA_WEBHOOK_URL,secretos.VAR_CASA_WEBHOOK_SECRET,'respuesta privada','información financiera',gasto.descripcion,gasto.monto])assert.ok(!texto.includes(privado));
});

test('timeout configurado a 5 segundos; secretos o contexto ausentes omiten el envío de manera segura',async(t)=>{
	t.mock.method(console,'warn',(...args:unknown[])=>{avisos.push(args);});
	const {api,peticiones}=await preparar(); await api.guardarGasto(gasto); const evento=peticiones[0].evento;
	const fondo=segundoPlano(), destino=receptor();
	for(const configuracion of [{},{VAR_CASA_WEBHOOK_URL:secretos.VAR_CASA_WEBHOOK_URL},{VAR_CASA_WEBHOOK_SECRET:secretos.VAR_CASA_WEBHOOK_SECRET}])programarNotificacion(evento,configuracion,fondo,destino.enviar);
	programarNotificacion(evento,secretos,undefined,destino.enviar);
	programarNotificacion(evento,{...secretos,VAR_CASA_WEBHOOK_URL:'http://inseguro.example'},fondo,destino.enviar);
	assert.equal(destino.peticiones.length,0); assert.equal(fondo.tareas.length,0); assert.equal(avisos.length,5);
	let limite=0;
	t.mock.method(AbortSignal,'timeout',(ms:number)=>{limite=ms;return new AbortController().signal;});
	programarNotificacion(evento,secretos,fondo,destino.enviar); await Promise.all(fondo.tareas); assert.equal(limite,5000);
});

test('fallo al programar waitUntil o el callback no altera el COMMIT',async(t)=>{
	t.mock.method(console,'warn',(...args:unknown[])=>{avisos.push(args);});
	const db=new ClienteAuditoria();
	const api=db.api(undefined,()=>{throw new Error('No divulgar este error');});
	await api.guardarCategoria({nombre:'Categoría'}); const guardado=await api.guardarGasto(gasto);
	assert.equal(guardado.id,1);assert.equal(db.llamadas.at(-1)!.sql,'COMMIT');assert.equal(avisos.length,1);
	assert.ok(!JSON.stringify(avisos).includes('No divulgar'));
	const destino=receptor();
	programarNotificacion({event_id:'9007199254740999',actor:'paya',accion:'create',entidad:'gasto',entidad_id:1,origen:'web',datos_anteriores:null,datos_nuevos:gasto,contexto:{categoria_nombre:'Categoría'},created_at:'2026-12-10T15:00:00Z'},secretos,{waitUntil(){throw new Error('No divulgar tampoco');}},destino.enviar);
	await Promise.resolve();
	assert.equal(avisos.length,2); assert.ok(!JSON.stringify(avisos).includes('No divulgar'));
});
