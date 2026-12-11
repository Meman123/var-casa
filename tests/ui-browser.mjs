// Comprobación local con fixtures: nunca abre conexiones ni modifica producción.
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { calcularSaldo, calcularTotales, resolverResponsabilidades } from '../src/lib/finance.ts';

const output=resolve('.astro/ui-review');
mkdirSync(output,{recursive:true});
const chunks=resolve('dist/server/chunks'), assets=resolve('dist/client/_astro');
const files=readdirSync(chunks), assetFiles=readdirSync(assets);
const manifestLine=readFileSync('dist/server/entry.mjs','utf8').split('\n').find(l=>l.startsWith('var _manifest = deserializeManifest('));
const builtManifest=JSON.parse(manifestLine.slice(manifestLine.indexOf('(')+1,manifestLine.lastIndexOf(')')));
const inlineStyles=[];
function collectStyles(value) {
	if (!value || typeof value!=='object') return;
	if (Array.isArray(value.styles)) for (const style of value.styles) if (style.type==='inline') inlineStyles.push(style.content);
	for(const child of Object.values(value)) if(typeof child==='object') collectStyles(child);
}
collectStyles(builtManifest);
console.log(`Estilos inline del build: ${inlineStyles.length}`);
registerHooks({
	resolve(specifier,context,next) {
		if (specifier==='cloudflare:workers') return {url:'data:text/javascript,export const env = {};',shortCircuit:true};
		return next(specifier,context);
	},
	load(url,context,next) {
		if (/\/db_[^/]+\.mjs$/.test(url)) {
			const original=readFileSync(new URL(url),'utf8');
			const llamada='return conBaseDatos((db) => trabajo(new Servicios(db, contexto, env.SESSION_SECRET, (evento) => programarNotificacion(evento, env, cfContext))));';
			assert.ok(original.includes(llamada),'El build cambió; revisar el adaptador de pruebas.');
			return {format:'module',source:original.replace(llamada,'return trabajo(globalThis.__uiApi);'),shortCircuit:true};
		}
		return next(url,context);
	}
});
const categorias=[{id:1,nombre:'Mercado',icono:'shopping-cart',color:'#256d50',activa:true},{id:2,nombre:'Comida fuera',icono:'utensils',color:'#a0533d',activa:true},{id:3,nombre:'Servicios',icono:'bulb',color:'#476cad',activa:true}];
const conceptos=[{id:1,categoria_id:3,nombre:'Unidad de prueba',precio_unitario:'9000.00',orden:0,activo:true},{id:2,categoria_id:3,nombre:'Complemento de prueba',precio_unitario:'1000.00',orden:1,activo:true}];
let precioCambiado=false;
const catalogos=()=>categorias.map(c=>({categoria_id:c.id,conceptos:c.id===3?conceptos:[],revision:precioCambiado?'revision-nueva':'revision-original'}));
let gastos=[{id:1,categoria_id:1,categoria_nombre:'Mercado',icono:'shopping-cart',color:'#256d50',descripcion:'Mercado de la semana',monto:'180000.00',fecha:'2026-12-09',pagado_por:'meman',split_meman:'50.00',split_paya:'50.00'},{id:2,categoria_id:2,categoria_nombre:'Comida fuera',icono:'utensils',color:'#a0533d',descripcion:'Almuerzo del domingo',monto:'85000.00',fecha:'2026-12-08',pagado_por:'paya',split_meman:'30.00',split_paya:'70.00'},{id:3,categoria_id:3,categoria_nombre:'Servicios',icono:'bulb',color:'#476cad',descripcion:'Internet de la casa',monto:'120000.00',fecha:'2026-12-06',pagado_por:'meman',split_meman:'50.00',split_paya:'50.00'}];
gastos=gastos.map(g=>({...g,...resolverResponsabilidades(g)}));
let pagos=[{id:1,de_quien:'paya',a_quien:'meman',monto:'20000.00',fecha:'2026-12-07',descripcion:'Abono de la semana'}];
const calls=[];
const actividad=[
	{id:'9007199254740999',actor:'paya',accion:'create',entidad:'gasto',entidad_id:1,datos_anteriores:null,datos_nuevos:{...gastos[0],created_at:'2026-12-10T15:30:00Z',updated_at:'2026-12-10T15:30:00Z'},origen:'web',created_at:'2026-12-10T15:30:00Z'},
	{id:'9007199254740998',actor:'meman',accion:'update',entidad:'gasto',entidad_id:2,datos_anteriores:{...gastos[1],monto:'35000.00'},datos_nuevos:{...gastos[1],monto:'40000.00'},origen:'web',created_at:'2026-12-10T14:00:00Z'},
	{id:'9007199254740997',actor:'paya',accion:'update',entidad:'categoria',entidad_id:3,datos_anteriores:{...categorias[2],created_at:'2026-12-01T15:00:00Z'},datos_nuevos:{...categorias[2],activa:false,created_at:'2026-12-01T15:00:00Z'},origen:'web',created_at:'2026-12-10T03:15:00Z'},
	{id:'9007199254740996',actor:'paya',accion:'delete',entidad:'transferencia',entidad_id:1,datos_anteriores:{...pagos[0],created_at:'2026-12-01T15:00:00Z'},datos_nuevos:null,origen:'web',created_at:'2026-12-09T21:00:00Z'},
];
actividad.splice(2,0,{id:'9007199254740990',actor:'paya',accion:'create',entidad:'plantilla_concepto',entidad_id:1,categoria_nombre:'Servicios',datos_anteriores:null,datos_nuevos:{...conceptos[0],created_at:'2026-12-10T13:00:00Z',updated_at:'2026-12-10T13:00:00Z'},origen:'web',created_at:'2026-12-10T13:00:00Z'});
for(let i=0;i<24;i++)actividad.push({...actividad[0],id:String(9007199254740900n-BigInt(i)),created_at:'2026-12-08T15:00:00Z'});
const filtro=(data,f={})=>data.filter(g=>(!f.desde||g.fecha>=f.desde)&&(!f.hasta||g.fecha<=f.hasta)&&(!f.categoria_id||g.categoria_id===f.categoria_id)&&(!f.pagado_por||(g.pagado_por??g.de_quien)===f.pagado_por)).slice(f.offset??0,(f.offset??0)+(f.limite??100));
function api(empty=false,saldado=false) {
	const g=empty?[]:gastos,p=empty?[]:pagos;
	return {
		categorias:async (activas)=>empty?[]:categorias.filter(c=>!activas||c.activa),
		conceptos:async()=>empty?[]:conceptos, plantillas:async()=>empty?[]:catalogos(),
		actividad:async f=>{const eventos=(empty?[]:actividad).filter(e=>(!f.actor||e.actor===f.actor)&&(!f.accion||e.accion===f.accion)&&(!f.entidad||e.entidad===f.entidad));return{eventos:eventos.slice(f.offset,f.offset+f.limite),hay_mas:eventos.length>f.offset+f.limite,limite:f.limite,offset:f.offset};},
		saldo:async()=>saldado?calcularSaldo([],[]):calcularSaldo(g,p),resumen:async()=>calcularTotales(g),
        ultimaTransferencia:async()=>p[0]??null,
        estadoCuenta:async mes=>({mes,hasta:mes+'-31',actual:false,inicial:calcularSaldo([],[]),periodo:calcularSaldo(g,p),final:calcularSaldo(g,p),diferencia_gastos:calcularSaldo(g,[]).saldo_meman}),
		gasto:async()=>g[0],transferencia:async()=>p[0],
		gastos:async f=>filtro(g,f),transferencias:async f=>filtro(p,f),
		movimientos:async f=>[...filtro(g,f).map(datos=>({tipo:'gasto',datos})),...filtro(p,f).map(datos=>({tipo:'transferencia',datos}))].sort((a,b)=>b.datos.fecha.localeCompare(a.datos.fecha)),
		distribucion:async()=>categorias.map(c=>({...c,categoria_id:c.id,total:g.filter(x=>x.categoria_id===c.id).reduce((s,x)=>s+Number(x.monto),0).toFixed(2)})).filter(c=>Number(c.total)>0),
		evolucion:async()=>empty?[]:[{mes:'2026-12',total_gastado:'385000.00'},{mes:'2026-11',total_gastado:'320000.00'},{mes:'2026-10',total_gastado:'410000.00'}],
	};
}
const routeFiles=new Map();
for (const file of files) {
	const source=readFileSync(resolve(chunks,file),'utf8');
	if (!source.includes('var page = () =>')) continue;
	const matches=[...source.matchAll(/var \$\$file = "[^"]*\/src\/pages\/([^"\n]+)\.astro"/g)];
	const page=matches.at(-1)?.[1];
	if (page) routeFiles.set(page,file);
}
const scripts=assetFiles.filter(f=>f.includes('_type_script_')&&f.endsWith('.js'));
function resolveScript(id) {
	const base=id.split('/').at(-1).split('?')[0];
	let candidates=scripts.filter(f=>f.startsWith(`${base}_`));
	if (base==='index.astro') {
		const marker=id.includes('/estadisticas/')?'grafico-evolucion':id.includes('/movimientos/')?'filtros-movimientos':id.includes('/actividad/')?'filtros-actividad':'form-logout';
		candidates=candidates.filter(f=>readFileSync(resolve(assets,f),'utf8').includes(marker));
	}
	if (!candidates.length) throw new Error(`No se encontró script ${id}`);
	return `/_astro/${candidates[0]}`;
}
const container=await AstroContainer.create({resolve:resolveScript});
const routes={'/':'index','/login':'login','/actividad':'actividad/index','/movimientos':'movimientos/index','/estadisticas':'estadisticas/index','/configuracion':'configuracion/index','/gastos/nuevo':'gastos/nuevo','/gastos/1/editar':'gastos/[id]/editar','/transferencias/nueva':'transferencias/nueva','/transferencias/1/editar':'transferencias/[id]/editar'};
const server=createServer(async(req,res)=>{
	try {
		const url=new URL(req.url,'http://127.0.0.1');
		if (url.pathname.startsWith('/_astro/')) {const filename=resolve(assets,url.pathname.split('/').at(-1));res.setHeader('Content-Type',filename.endsWith('.css')?'text/css':'text/javascript');res.end(readFileSync(filename));return;}
		if (url.pathname.startsWith('/api/')) {
			let body='';for await(const chunk of req) body+=chunk;
			calls.push({path:url.pathname,method:req.method,body:body?JSON.parse(body):null});
			await new Promise(r=>setTimeout(r,180));
			res.setHeader('Content-Type','application/json');
			if(url.pathname==='/api/gastos'&&req.method==='POST'&&JSON.parse(body).plantilla?.modo==='actual'&&!precioCambiado) {precioCambiado=true;conceptos[0].precio_unitario='10000.00';res.statusCode=409;res.end(JSON.stringify({error:'La plantilla cambió. Revisa los precios y confirma el nuevo total antes de guardar.',codigo:'plantilla_actualizada',plantilla:catalogos().find(c=>c.categoria_id===3)}));}
			else if(url.pathname==='/api/gastos'&&req.method==='POST') {const nuevo={...gastos[0],...JSON.parse(body),id:4};Object.assign(nuevo,resolverResponsabilidades(nuevo));gastos.push(nuevo);res.end(JSON.stringify(nuevo));}
			else if(url.pathname==='/api/categorias'&&req.method==='POST') {const nueva={id:categorias.length+1,...JSON.parse(body)};categorias.push(nueva);res.end(JSON.stringify(nueva));}
			else if(url.pathname==='/api/plantilla-conceptos') {const entrada=JSON.parse(body);const nuevo={...entrada,id:entrada.id??Math.max(0,...conceptos.map(c=>c.id))+1};const indice=conceptos.findIndex(c=>c.id===nuevo.id);if(indice>=0)conceptos[indice]=nuevo;else conceptos.push(nuevo);res.end(JSON.stringify(nuevo));}
			else if(url.pathname==='/api/login') {res.statusCode=401;res.end(JSON.stringify({error:'Contraseña incorrecta.'}));}
			else res.end(JSON.stringify({id:1}));
			return;
		}
		if (url.pathname==='/favicon.svg') {res.setHeader('Content-Type','image/svg+xml');res.end(readFileSync('public/favicon.svg'));return;}
		const route=routes[url.pathname];
		if(!route){res.statusCode=404;res.end('Not found');return;}
		globalThis.__uiApi=api(url.searchParams.has('empty'),url.searchParams.has('saldado'));
		const loaded=await import(pathToFileURL(resolve(chunks,routeFiles.get(route))).href);
		let html=await container.renderToString(loaded.page().default,{request:new Request(`http://127.0.0.1:${server.address().port}${req.url}`),params:{id:'1'},locals:{session:{autenticado:true,persona:url.searchParams.get('persona')==='meman'?'meman':'paya'}},partial:false});
		html=html.replace('</head>',assetFiles.filter(f=>f.endsWith('.css')).map(f=>`<link rel="stylesheet" href="/_astro/${f}">`).join('')+`<style>${[...new Set(inlineStyles)].join('\n')}</style></head>`);
		res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);
	}catch(e){console.error(e);res.statusCode=500;res.end(String(e));}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base=`http://127.0.0.1:${server.address().port}`;
// También se guarda el HTML para inspección local sin servicios externos.
const first=await fetch(`${base}/?mes=2026-12`);const html=await first.text();
assert.equal(first.status,200,html);
writeFileSync(resolve(output,'inicio.html'),html);
assert.match(html,/Última transferencia/);assert.match(html,/Corresponde a cada uno/);
assert.doesNotMatch(html,/Desembols?/);
console.log(`SSR de prueba listo: ${base}`);

const browser=spawn(process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--disable-gpu','--no-first-run','--remote-debugging-port=0',`--user-data-dir=${resolve(output,`chrome-v14-${process.pid}`)}`,'about:blank'],{windowsHide:true,stdio:['ignore','ignore','pipe']});
try {
	const endpoint=await new Promise((resolveEndpoint,reject)=>{const timeout=setTimeout(()=>reject(new Error('Chrome no inició')),15000);browser.stderr.on('data',data=>{const m=String(data).match(/DevTools listening on (ws:\/\/[^\s]+)/);if(m){clearTimeout(timeout);resolveEndpoint(m[1]);}});browser.on('error',reject);});
	const host=String(endpoint).replace('ws://','http://').replace(/\/devtools\/browser\/.*/, '');
	const targets=await(await fetch(`${host}/json/list`,{signal:AbortSignal.timeout(5000)})).json();
	const socket=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
	await new Promise((r,reject)=>{const timer=setTimeout(()=>reject(new Error('Chrome no abrió CDP')),10000);socket.addEventListener('open',()=>{clearTimeout(timer);r();},{once:true});socket.addEventListener('error',()=>{clearTimeout(timer);reject(new Error('Chrome cerró CDP'));},{once:true});});
	let id=0,aceptarDialogo=false;const pending=new Map(),errors=[];
	socket.addEventListener('message',e=>{const data=JSON.parse(e.data);if(data.id){const job=pending.get(data.id);pending.delete(data.id);if(data.error)job.reject(data.error);else job.resolve(data.result);}if(data.method==='Runtime.exceptionThrown')errors.push(data.params.exceptionDetails.text);if(data.method==='Page.javascriptDialogOpening')void cdp('Page.handleJavaScriptDialog',{accept:aceptarDialogo});});
	const cdp=(method,params={})=>new Promise((resolve,reject)=>{const actual=++id;const timer=setTimeout(()=>{pending.delete(actual);reject(new Error(`Chrome no respondió: ${method}`));},10000);pending.set(actual,{resolve:value=>{clearTimeout(timer);resolve(value);},reject:error=>{clearTimeout(timer);reject(error);}});socket.send(JSON.stringify({id:actual,method,params}));});
	await cdp('Page.enable');await cdp('Runtime.enable');
	const evaluate=async expression=>{const result=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw new Error(JSON.stringify(result.exceptionDetails));return result.result.value;};
	async function waitFor(expression){for(let i=0;i<60;i++){if(await evaluate(expression))return;await new Promise(r=>setTimeout(r,100));}throw new Error(`Tiempo agotado: ${expression}`);}
	async function open(path){await cdp('Page.navigate',{url:`${base}${path}`});await waitFor(`document.readyState==='complete' && !!document.querySelector('main')`);await new Promise(r=>setTimeout(r,200));await evaluate('window.scrollTo({top:0,behavior:"instant"})');}
	async function screenshot(name){const result=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(resolve(output,`${name}.png`),Buffer.from(result.data,'base64'));}
	for(const width of [390,1440]){
		await cdp('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<800});
		for(const path of ['/?mes=2026-12','/estadisticas?mes=2026-12','/gastos/nuevo','/transferencias/nueva']){
			await open(path);
			assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'),true,`Desbordamiento ${width} ${path}`);
			if(width===390||width===1440)await screenshot(`${path.split('?')[0].replaceAll('/','-')||'inicio'}-${width}`);
		}
		await open('/gastos/nuevo');
		await evaluate(`document.querySelector('#categoria_id').value='3';document.querySelector('#categoria_id').dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('[aria-label="Aumentar Unidad de prueba"]').click()`);
		assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'),true,`Desbordamiento plantilla ${width}`);
		if(width===390||width===1440)await screenshot(`plantilla-${width}`);
		await open('/configuracion?categoria=3&plantilla=1');
		await evaluate(`document.querySelector('.categoria-detalle[open] .concepto-editor').open=true;document.querySelector('.categoria-detalle[open] .editor-conceptos').scrollIntoView({block:'start',behavior:'instant'});window.scrollBy({top:-20,behavior:'instant'})`);
		assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'),true,`Desbordamiento editor ${width}`);
		if(width===390||width===1440)await screenshot(`editor-conceptos-${width}`);
	}
	await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:900,deviceScaleFactor:1,mobile:true});
	await open('/estadisticas?mes=2026-12');
	assert.match(await evaluate('document.body.textContent'),/Estado de cuenta mensual/);
	assert.match(await evaluate('document.body.textContent'),/Saldo al inicio del mes/);
	await open('/gastos/nuevo');
	assert.equal(await evaluate(`document.querySelector('#guardar-gasto').getBoundingClientRect().bottom < innerHeight-70`),true,'Guardar gasto debe quedar accesible sobre la navegación');
	await evaluate(`document.querySelector('#monto').value='1.50'`);
	assert.equal(await evaluate(`document.querySelector('#monto').validity.stepMismatch`),true);
	await evaluate(`document.querySelector('#monto').value='101';document.querySelector('#monto').dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('input[name=reparto][value=custom]').click();document.querySelector('#porcentaje-meman').value='33.33';document.querySelector('#porcentaje-meman').dispatchEvent(new Event('input',{bubbles:true}));`);
	assert.equal(await evaluate(`document.querySelector('#porcentaje-paula').value`),'66.67');
	assert.match(await evaluate(`document.querySelector('#asume-meman').textContent`),/34/);
	await evaluate(`document.querySelector('input[name=pagado_por][value=conjunto]').click()`);
	assert.equal(await evaluate(`document.querySelector('#ayuda-ambos').hidden`),false);
	await evaluate(`document.querySelector('#descripcion').value='Prueba de interfaz';document.querySelector('#form-gasto').requestSubmit();document.querySelector('#form-gasto').dispatchEvent(new Event('submit',{cancelable:true,bubbles:true}));`);
	await waitFor(`location.pathname==='/' && !document.querySelector('#form-gasto')`);
	assert.equal(calls.filter(c=>c.path==='/api/gastos').length,1,'Envío duplicado');
	assert.equal(calls.find(c=>c.path==='/api/gastos').body.split_paya,'66.67');
	await open('/gastos/nuevo');
	assert.equal(await evaluate(`document.querySelector('input[name=pagado_por]:checked').value`),'conjunto');

	// Plantillas: cantidades exactas, descripción libre, modo manual y confirmación 409.
	await evaluate(`document.querySelector('#categoria_id').value='3';document.querySelector('#categoria_id').dispatchEvent(new Event('change',{bubbles:true}));`);
	assert.equal(await evaluate(`document.querySelector('#monto').readOnly`),true);
	const enviosCero=calls.filter(c=>c.path==='/api/gastos').length;
	await evaluate(`document.querySelector('#descripcion').value='Sin cantidades';document.querySelector('#form-gasto').requestSubmit();`);
	assert.equal(calls.filter(c=>c.path==='/api/gastos').length,enviosCero);
	assert.equal(await evaluate(`document.querySelector('#error-gasto').hidden`),false);
	await evaluate(`document.querySelector('#descripcion').value=''`);
	await evaluate(`document.querySelector('[aria-label="Aumentar Unidad de prueba"]').click();document.querySelector('[aria-label="Aumentar Unidad de prueba"]').click();document.querySelector('[aria-label="Aumentar Complemento de prueba"]').click();`);
	assert.equal(await evaluate(`document.querySelector('#monto').value`),'19000');
	assert.equal(await evaluate(`document.querySelector('#descripcion').value`),'2 × Unidad de prueba, 1 × Complemento de prueba');
	await screenshot('plantilla-calculada-390');
	await evaluate(`document.querySelector('#descripcion').value='Descripción a mi manera';document.querySelector('#descripcion').dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('[aria-label="Aumentar Complemento de prueba"]').click();`);
	assert.equal(await evaluate(`document.querySelector('#descripcion').value`),'Descripción a mi manera');
	const previos=calls.filter(c=>c.path==='/api/gastos').length;
	await evaluate(`document.querySelector('#form-gasto').requestSubmit()`);
	await waitFor(`!document.querySelector('.aviso-precios').hidden`);
	assert.equal(calls.filter(c=>c.path==='/api/gastos').length,previos+1,'El 409 no reenvía automáticamente');
	assert.equal(await evaluate(`document.querySelector('#monto').value`),'22000');
	assert.match(await evaluate(`document.querySelector('#guardar-gasto').textContent`),/Confirmar y guardar/);
	await screenshot('plantilla-confirmar-precios-390');
	await evaluate(`document.querySelector('#form-gasto').requestSubmit()`);
	await waitFor(`location.pathname==='/' && !document.querySelector('#form-gasto')`);
	assert.equal(calls.filter(c=>c.path==='/api/gastos').at(-1).body.plantilla.revision,'revision-nueva');
	await open('/gastos/nuevo');
	await evaluate(`document.querySelector('#categoria_id').value='3';document.querySelector('#categoria_id').dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('.cambiar-modo-plantilla').click();`);
	assert.equal(await evaluate(`document.querySelector('#monto').readOnly`),false);
	assert.equal(await evaluate(`document.querySelector('.plantilla-calculada').hidden`),true);
	await evaluate(`document.querySelector('.cambiar-modo-plantilla').click()`);
	assert.equal(await evaluate(`document.querySelector('#cantidad-1').value`),'0');
	await evaluate(`document.querySelector('#categoria_id').value='1';document.querySelector('#categoria_id').dispatchEvent(new Event('change',{bubbles:true}));`);
	assert.equal(await evaluate(`document.querySelector('.campos-plantilla').hidden`),true);
	assert.equal(await evaluate(`document.querySelector('#monto').value`),'');
	// Edición con precios históricos aun cuando el catálogo ya cambió.
	const detalle=[{concepto_id:1,nombre:'Nombre histórico',cantidad:2,precio_unitario:'100.00',subtotal:'200'}];
	const original=gastos[0];gastos[0]={...original,categoria_id:3,detalle_plantilla:detalle,monto:'200'};
	await open('/gastos/1/editar');
	assert.equal(await evaluate(`document.querySelector('#monto').value`),'200');
	assert.match(await evaluate(`document.querySelector('.plantilla-contexto').textContent`),/Precios guardados/);
	await evaluate(`document.querySelector('[aria-label="Aumentar Nombre histórico"]').click()`);
	assert.equal(await evaluate(`document.querySelector('#monto').value`),'300');
	await screenshot('plantilla-historica-390');
	await evaluate(`document.querySelector('#categoria_id').value='1';document.querySelector('#categoria_id').dispatchEvent(new Event('change',{bubbles:true}))`);
	assert.equal(await evaluate(`document.querySelector('#categoria_id').value`),'3','Cancelar conserva categoría y desglose');
	aceptarDialogo=true;
	await evaluate(`document.querySelector('#categoria_id').value='1';document.querySelector('#categoria_id').dispatchEvent(new Event('change',{bubbles:true}))`);
	assert.equal(await evaluate(`document.querySelector('#monto').value`),'');
	assert.equal(await evaluate(`document.querySelector('.campos-plantilla').hidden`),true);
	aceptarDialogo=false;
	gastos[0]=original;
	await open('/transferencias/nueva');
	assert.equal(await evaluate(`document.querySelector('input[name=de_quien]').value`),'paya');
	await evaluate(`document.querySelector('#cambiar-direccion').click()`);
	assert.equal(await evaluate(`document.querySelector('input[name=de_quien]').value`),'meman');
	assert.equal(await evaluate(`document.querySelector('input[name=a_quien]').value`),'paya');
	await open('/movimientos?mes=2026-12');
	await evaluate(`document.querySelector('input[name=tipo][value=transferencia]').click()`);
	await waitFor(`location.search.includes('tipo=transferencia') && !!document.querySelector('.movimiento')`);
	assert.equal(await evaluate(`document.querySelectorAll('.movimiento:not(.transferencia)').length`),0);
	await open('/gastos/1/editar');
	await evaluate(`document.querySelector('#eliminar-gasto').click()`);
	assert.equal(calls.filter(c=>c.path==='/api/gastos'&&c.method==='DELETE').length,0,'Cancelar debe conservar el gasto');
	aceptarDialogo=true;
	await evaluate(`document.querySelector('#eliminar-gasto').click()`);
	await waitFor(`location.pathname==='/movimientos'`);
	assert.equal(calls.filter(c=>c.path==='/api/gastos'&&c.method==='DELETE').length,1);
	await open('/configuracion');
	await evaluate(`document.querySelector('.form-categoria:not([data-id=""])');const f=document.querySelector('.form-categoria[data-id=""]');f.querySelector('input[name=nombre]').value='Categoría de prueba';f.requestSubmit();`);
	await waitFor(`Array.from(document.querySelectorAll('.categoria-detalle>summary')).some(e=>e.textContent.includes('Categoría de prueba'))`);
	await open('/configuracion?categoria=3&plantilla=1');
	assert.equal(await evaluate(`document.querySelector('.categoria-detalle[open] .editor-conceptos').open`),true);
	await screenshot('configuracion-plantilla-390');
	await evaluate(`{const f=document.querySelector('.categoria-detalle[open] .form-concepto:not([data-id])');f.querySelector('[name=nombre]').value='Nuevo concepto de prueba';f.querySelector('[name=precio_unitario]').value='1200';f.requestSubmit();}`);
	await waitFor(`!document.querySelector('.form-concepto[aria-busy=true]')`);
	assert.equal(calls.filter(c=>c.path==='/api/plantilla-conceptos').at(-1).body.categoria_id,3);
	await waitFor(`document.body.textContent.includes('Nuevo concepto de prueba')`);
	await evaluate(`{const f=document.querySelector('.form-concepto[data-id="1"]');f.closest('.concepto-editor').open=true;f.querySelector('[name=activo]').checked=false;f.requestSubmit();}`);
	await waitFor(`document.querySelector('.categoria-detalle[open] .concepto-editor summary').textContent.includes('Inactivo')`);
	assert.equal(calls.filter(c=>c.path==='/api/plantilla-conceptos').at(-1).method,'PUT');
	await evaluate(`{const f=document.querySelector('.form-concepto[data-id="1"]');f.closest('.concepto-editor').open=true;f.querySelector('[name=activo]').checked=true;f.requestSubmit();}`);
	await waitFor(`!document.querySelector('.categoria-detalle[open] .concepto-editor summary').textContent.includes('Inactivo')`);
	await open('/login');
	assert.equal(await evaluate(`document.querySelectorAll('#form-login input:not([type=hidden])').length`),1,'El login conserva solo el campo contraseña');
	await evaluate(`document.querySelector('#password').value='incorrecta';document.querySelector('#form-login').requestSubmit()`);
	await waitFor(`!document.querySelector('#error-login').hidden`);
	assert.equal(await evaluate(`document.querySelector('#error-login').textContent`),'Contraseña incorrecta.');
	await open('/?mes=2026-12&saldado=1');
	assert.equal(await evaluate("!!document.querySelector('.saldado .ultima-transferencia')"),true);
	await open('/?mes=2026-12&empty=1');
	assert.match(await evaluate('document.body.textContent'),/Están a mano/);
	await open('/gastos/nuevo?empty=1');
	assert.match(await evaluate('document.body.textContent'),/Primero, una categoría/);
	await open('/actividad');
	assert.equal(await evaluate(`document.querySelectorAll('.nav-movil a').length`),3);
	assert.equal(await evaluate(`document.querySelectorAll('.linea-tiempo button,.linea-tiempo a[href*="editar"]').length`),0);
	await evaluate(`document.querySelector('.detalle-actividad summary').click()`);
	assert.equal(await evaluate(`document.querySelector('.detalle-actividad').open`),true);
	assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'),true);
	await screenshot('actividad-detalle-390');
	await evaluate(`document.querySelector('select[name=actor]').value='meman';document.querySelector('#filtros-actividad').requestSubmit()`);
	await waitFor(`location.search.includes('actor=meman')&&!!document.querySelector('.evento')`);
	assert.equal(await evaluate(`document.querySelectorAll('.autor-avatar.paula').length`),0);
	await open('/actividad');
	await evaluate(`document.querySelector('.paginacion-actividad a[href*="offset=25"]').click()`);
	await waitFor(`location.search.includes('offset=25')&&document.querySelectorAll('.evento').length===4`);
	await open('/actividad?entidad=plantilla_concepto');
	assert.equal(await evaluate(`document.querySelectorAll('.evento').length`),1);
	assert.match(await evaluate(`document.querySelector('.evento-texto').textContent`),/añadió el concepto/);
	await open('/actividad?empty=1');
	assert.match(await evaluate('document.body.textContent'),/Aún no hay actividad/);
	await open('/configuracion');
	assert.match(await evaluate(`document.querySelector('.identidad-sesion').textContent`),/Paula/);
	await open('/configuracion?persona=meman');
	assert.match(await evaluate(`document.querySelector('.identidad-sesion').textContent`),/Meman/);
	await open('/?mes=2026-12');
	assert.equal(await evaluate(`!!document.querySelector('a[href="/actividad"]')`),true);
	await evaluate(`document.querySelector('#boton-tema').click()`);
	await screenshot('inicio-oscuro-390');
	await open('/actividad');
	await screenshot('actividad-oscuro-390');
	assert.equal(errors.length,0,JSON.stringify(errors));
	await open('/gastos/nuevo');
	await evaluate(`document.querySelector('#categoria_id').value='3';document.querySelector('#categoria_id').dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('[aria-label=\"Aumentar Unidad de prueba\"]').click()`);
	await screenshot('plantilla-oscuro-390');
	console.log('UI: revisión móvil/escritorio de v1.4 sin desbordamiento; plantillas, edición de conceptos, revisión de precios, monto cero, modo manual e histórico; flujos originales, login, identidad, historial, filtros, paginación y temas correctos.');
	socket.close();
} finally {browser.kill();server.close();}
