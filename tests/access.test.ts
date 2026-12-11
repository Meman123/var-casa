import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import type { APIContext } from 'astro';
import { COOKIE, crearValorCookie, leerSesion } from '../src/lib/session.ts';
import { AppError } from '../src/lib/errors.ts';

const secreto='secreto-de-prueba-con-al-menos-32-caracteres';
const entorno={SESSION_SECRET:secreto,MEMAN_PASSWORD:'solo-prueba-meman',PAYA_PASSWORD:'solo-prueba-paya',LOGIN_LIMITER:{async limit(){return{success:true};}}};
const consultas: unknown[]=[];
Object.assign(globalThis,{__authEnv:entorno,__serviciosActividad:{async actividad(f:unknown){consultas.push(f);return{eventos:[],limite:25,offset:0,hay_mas:false};}}});
registerHooks({
	resolve(specifier,context,next){
		if(specifier==='cloudflare:workers')return{url:'data:text/javascript,export const env=globalThis.__authEnv;',shortCircuit:true};
		if(specifier==='astro:middleware')return{url:'data:text/javascript,export const defineMiddleware=fn=>fn;',shortCircuit:true};
		if(specifier.startsWith('.')&&context.parentURL?.startsWith('file:')){
			const posible=new URL(`${specifier}.ts`,context.parentURL);if(existsSync(posible))return next(posible.href,context);
		}
		return next(specifier,context);
	},
	load(url,context,next){
		if(url.endsWith('/src/lib/db.ts'))return{format:'module',source:'export const conServicios=(trabajo)=>trabajo(globalThis.__serviciosActividad);',shortCircuit:true};
		if(url.endsWith('/src/pages/api/login.ts'))return{format:'module-typescript',source:readFileSync(new URL(url),'utf8').replaceAll('import.meta.env.PROD','false'),shortCircuit:true};
		return next(url,context);
	}
});
const {onRequest}=await import('../src/middleware.ts');
const historial=await import('../src/pages/api/actividad.ts');
const login=await import('../src/pages/api/login.ts');
const conceptos=await import('../src/pages/api/plantilla-conceptos.ts');
const plantillas=await import('../src/pages/api/plantillas.ts');
function contexto(path: string, cookie?: string, method='GET', cuerpo?: unknown){
	const cookies: {value:string;options:Record<string,unknown>}[]=[];
	const url=new URL(path,'https://casa.example');
	const c={url,request:new Request(url,{method,headers:{Origin:url.origin,...(cuerpo?{'Content-Type':'application/json'}:{})},body:cuerpo?JSON.stringify(cuerpo):undefined}),locals:{},cookies:{get:()=>cookie?{value:cookie}:undefined,set:(_name:string,value:string,options:Record<string,unknown>)=>cookies.push({value,options})},redirect:(url:string,status:number)=>new Response(null,{status,headers:{Location:url}})} as unknown as APIContext;
	return{c,cookies};
}

test('PWA conserva sesión de 30 días y no-store en HTML privado, API y redirecciones sin sesión',async()=>{
	assert.equal(COOKIE.maxAgeSegundos,30*24*60*60);
	for(const path of ['/','/gastos/nuevo','/estadisticas','/api/gastos','/api/saldo','/api/pagos-saldo']){
		for(const cookie of [undefined,await crearValorCookie(secreto,'meman')]){
			const {c}=contexto(path,cookie);
			const response=await onRequest(c,async()=>new Response('contenido de prueba')) as Response;
			assert.match(response.headers.get('Cache-Control')!,/no-store/);
			assert.equal(response.headers.get('Set-Cookie'),null);
		}
	}
});
test('historial y API rechazan visitantes y cookies antiguas; permiten ambas identidades',async()=>{
	for(const path of ['/actividad','/api/actividad']){
		for(const cookie of [undefined,'autenticado.9999999999999.firma']){
			const {c}=contexto(path,cookie);let siguiente=false;
			const response=await onRequest(c,async()=>{siguiente=true;return new Response('privado');}) as Response;
			assert.equal(siguiente,false);assert.equal(response.status,path.startsWith('/api')?401:302);
		}
		for(const persona of ['meman','paya'] as const){
			const {c}=contexto(path,await crearValorCookie(secreto,persona));
			const response=await onRequest(c,async()=>new Response('privado')) as Response;
			assert.equal(response.status,200);assert.deepEqual(c.locals.session,{autenticado:true,persona});
			assert.match(response.headers.get('Cache-Control')!,/no-store/);
		}
	}
});
test('endpoint de actividad solo exporta GET y exige sesión incluso sin middleware',async()=>{
	assert.deepEqual(Object.keys(historial),['GET']);
	const {c}=contexto('/api/actividad');
	assert.equal((await historial.GET(c) as Response).status,401);
	c.locals.session={autenticado:true,persona:'paya'};
	c.url.search='?actor=meman&accion=delete&entidad=gasto&limite=10&offset=20';
	assert.equal((await historial.GET(c) as Response).status,200);
	assert.deepEqual(consultas.at(-1),{actor:'meman',accion:'delete',entidad:'gasto',limite:10,offset:20});
	c.url.search='?actor=admin';assert.equal((await historial.GET(c) as Response).status,400);
});
test('login real emite la identidad de la contraseña e ignora el actor del body',async()=>{
	for(const persona of ['meman','paya'] as const){
		const {c,cookies}=contexto('/api/login',undefined,'POST',{password:persona==='meman'?entorno.MEMAN_PASSWORD:entorno.PAYA_PASSWORD,actor:persona==='meman'?'paya':'meman'});
		assert.equal((await login.POST(c) as Response).status,200);
		assert.deepEqual(await leerSesion(secreto,cookies[0].value),{autenticado:true,persona});
		assert.equal(cookies[0].options.httpOnly,true);assert.equal(cookies[0].options.secure,true);assert.equal(cookies[0].options.sameSite,'lax');
	}
});
test('login mantiene rate limiting, errores de configuración y contraseña incorrecta',async()=>{
	let {c,cookies}=contexto('/api/login',undefined,'POST',{password:'incorrecta'});
	assert.equal((await login.POST(c) as Response).status,401);assert.equal(cookies.length,0);
	const original=entorno.LOGIN_LIMITER.limit;
	entorno.LOGIN_LIMITER.limit=async()=>({success:false});
	const response=await login.POST(c) as Response;assert.equal(response.status,429);assert.equal(response.headers.get('Retry-After'),'60');
	entorno.LOGIN_LIMITER.limit=original;
	const password=entorno.PAYA_PASSWORD;entorno.PAYA_PASSWORD=entorno.MEMAN_PASSWORD;
	({c,cookies}=contexto('/api/login',undefined,'POST',{password:entorno.MEMAN_PASSWORD}));
	assert.equal((await login.POST(c) as Response).status,503);assert.equal(cookies.length,0);
	entorno.PAYA_PASSWORD='';assert.equal((await login.POST(c) as Response).status,503);entorno.PAYA_PASSWORD=password;
});
test('middleware conserva protección de origen en login y en modificaciones autenticadas',async()=>{
	for(const path of ['/api/login','/api/gastos','/api/actividad','/api/plantilla-conceptos']){
		const {c}=contexto(path,await crearValorCookie(secreto,'meman'),'POST',{password:'x'});
		c.request.headers.set('Origin','https://externo.example');
		assert.equal((await onRequest(c,async()=>new Response('no debe ejecutarse')) as Response).status,403);
	}
});

test('catálogos y conceptos exigen sesión; conceptos no exportan eliminación física',async()=>{
	assert.deepEqual(Object.keys(conceptos).sort(),['GET','POST','PUT']);
	assert.deepEqual(Object.keys(plantillas),['GET']);
	for (const [path,ruta] of [['/api/plantilla-conceptos',conceptos],['/api/plantillas',plantillas]] as const) {
		assert.equal((await ruta.GET(contexto(path).c) as Response).status,401);
		for (const persona of ['meman','paya'] as const) {
			const {c}=contexto(path,await crearValorCookie(secreto,persona));
			assert.equal((await onRequest(c,async()=>new Response('autorizado')) as Response).status,200);
			assert.equal(c.locals.session.persona,persona);
		}
	}
});

test('el contrato HTTP de precio actualizado devuelve 409 y solo datos de catálogo, sin secretos',async()=>{
	const {endpoint}=await import('../src/lib/http.ts');
	const plantilla={categoria_id:1,conceptos:[],revision:'revision-publica-de-prueba'};
	const ruta=endpoint(async()=>{throw new AppError('Revisa los precios.',409,{codigo:'plantilla_actualizada',plantilla});});
	const {c}=contexto('/api/gastos'); c.locals.session={autenticado:true,persona:'meman'};
	const respuesta=await ruta(c) as Response;
	assert.equal(respuesta.status,409); assert.match(respuesta.headers.get('Cache-Control')!,/no-store/);
	const cuerpo=await respuesta.text(); assert.deepEqual(JSON.parse(cuerpo),{error:'Revisa los precios.',codigo:'plantilla_actualizada',plantilla});
	assert.ok(!cuerpo.includes(secreto)); assert.ok(!cuerpo.includes(entorno.MEMAN_PASSWORD));
});
