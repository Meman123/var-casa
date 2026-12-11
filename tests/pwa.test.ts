import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { inflateSync } from 'node:zlib';

const leer = (path: string) => readFileSync(new URL(`../${path}`,import.meta.url));
const origin = 'https://casa.yieldworks.com.co';
const permitidos = ['/offline','/icons/icon-192.png','/icons/icon-512.png','/icons/icon-maskable-512.png','/icons/apple-touch-icon.png'];

function worker() {
	const eventos = new Map<string,(e: any) => void>();
	const guardados = new Map<string,Map<string,Response>>();
	const peticiones: {url: string; opciones: RequestInit | undefined}[] = [];
	let sinRed = false, redireccion = false, fallarPath = '', claims = 0;
	const caches = {
		async open(name: string) {
			if (!guardados.has(name)) guardados.set(name,new Map());
			const contenido = guardados.get(name)!;
			return { async put(url: string,r: Response) { contenido.set(url,r.clone()); },async match(url: string) { return contenido.get(url)?.clone(); } };
		},
		async keys() { return [...guardados.keys()]; },
		async delete(name: string) { return guardados.delete(name); },
	};
	vm.runInNewContext(leer('public/sw.js').toString(),{
		self:{location:{origin},clients:{async claim(){claims++;}},addEventListener:(name: string,handler: (e: any)=>void)=>eventos.set(name,handler)},
		caches, URL, Response,
		async fetch(input: string | Request,opciones?: RequestInit) {
			const url=typeof input==='string'?input:input.url;
			peticiones.push({url,opciones});
			if(sinRed||url.endsWith(fallarPath)&&fallarPath)throw new TypeError('Sin conexión');
			const path=new URL(url).pathname;
			const response=new Response(path==='/offline'?'Pantalla pública sin datos':'respuesta de red',{
				headers:{'Content-Type':path.endsWith('.png')?'image/png':path.startsWith('/api/')?'application/json':'text/html'},
			});
			Object.defineProperty(response,'url',{value:redireccion?`${origin}/login`:url});
			Object.defineProperty(response,'redirected',{value:redireccion});
			return response;
		},
	});
	return {
		guardados,peticiones,caches,
		get claims(){return claims;},
		set sinRed(value: boolean){sinRed=value;},set redireccion(value: boolean){redireccion=value;},set fallarPath(value: string){fallarPath=value;},
		async ejecutar(name: string) { let tarea: Promise<unknown> | undefined;eventos.get(name)!({waitUntil:(p: Promise<unknown>)=>tarea=p});await tarea; },
		solicitar(path: string,method='GET',mode='cors',headers: HeadersInit={}) {
			let respuesta: Promise<Response> | undefined;
			eventos.get('fetch')!({request:{url:new URL(path,origin).href,method,mode,headers:new Headers(headers)},respondWith:(p: Promise<Response>)=>respuesta=p});
			return respuesta;
		},
	};
}

test('manifest estable, standalone y PNG con dimensiones declaradas; maskable opaco', () => {
	const manifest=JSON.parse(leer('public/manifest.webmanifest').toString());
	assert.equal(manifest.name,'Var Casa');assert.equal(manifest.short_name,'Var Casa');
	for(const campo of ['id','start_url','scope'])assert.equal(manifest[campo],'/');
	assert.equal(manifest.display,'standalone');
	const css=leer('src/styles/global.css').toString();
	assert.ok(css.includes(`--color-bg: ${manifest.theme_color}`));
	for(const icon of [...manifest.icons,{src:'/icons/apple-touch-icon.png',sizes:'180x180',type:'image/png'}]) {
		assert.equal(icon.type,'image/png');
		const png=leer(`public${icon.src}`),[ancho,alto]=icon.sizes.split('x').map(Number);
		assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
		assert.equal(png.readUInt32BE(16),ancho);assert.equal(png.readUInt32BE(20),alto);
	}
	assert.equal(manifest.icons.find((i: {purpose: string})=>i.purpose==='maskable').sizes,'512x512');
	// PNG RGB opaco: además de la firma/dimensiones comprobamos el contenido raster.
	const mask=leer('public/icons/icon-maskable-512.png');
	assert.equal(mask[25],2,'Maskable debe ser RGB sin transparencia');
	const datos: Buffer[]=[];let offset=8;
	while(offset<mask.length){const size=mask.readUInt32BE(offset);if(mask.toString('ascii',offset+4,offset+8)==='IDAT')datos.push(mask.subarray(offset+8,offset+8+size));offset+=12+size;}
	assert.ok(inflateSync(Buffer.concat(datos)).length>512*512*3);
});

test('instalación guarda exclusivamente los cinco recursos públicos y los solicita sin cookies ni redirecciones', async () => {
	const w=worker();await w.ejecutar('install');
	assert.equal(w.guardados.size,1);
	assert.deepEqual([...([...w.guardados.values()][0].keys())].sort(),permitidos.map(p=>origin+p).sort());
	for(const request of w.peticiones)assert.deepEqual(JSON.parse(JSON.stringify(request.opciones)),{credentials:'omit',redirect:'error',cache:'reload'});
});

test('un recurso redirigido o una descarga fallida impiden completar la instalación', async () => {
	const w=worker();w.redireccion=true;await assert.rejects(w.ejecutar('install'),/público PWA/);
	const roto=worker();roto.fallarPath='/offline';await assert.rejects(roto.ejecutar('install'),/Sin conexión/);
});

test('activación elimina solo versiones anteriores de su caché y conserva la actual y las ajenas', async () => {
	const w=worker();await w.ejecutar('install');
	const actual=[...w.guardados.keys()][0];
	await w.caches.open('var-casa-pwa-static-vieja');await w.caches.open('otra-aplicacion');
	await w.ejecutar('activate');
	assert.deepEqual([...w.guardados.keys()].sort(),[actual,'otra-aplicacion'].sort());assert.equal(w.claims,1);
});

test('HTML autenticado, login y API leen siempre red no-store, nunca Cache Storage', async () => {
	const w=worker();await w.ejecutar('install');
	const original=[...w.guardados.values()][0].size;
	for(const path of ['/','/login','/estadisticas?mes=2026-12','/api/saldo','/api/gastos','/api/pagos-saldo']) {
		assert.equal(await (await w.solicitar(path)!).text(),'respuesta de red');
		assert.equal(w.peticiones.at(-1)!.opciones?.cache,'no-store');
	}
	assert.equal([...w.guardados.values()][0].size,original);
	w.sinRed=true;
	for(const path of ['/api/saldo','/api/gastos','/estadisticas'])await assert.rejects(w.solicitar(path)!,/Sin conexión/);
});

test('offline solo sustituye navegación GET, devuelve 503 público y nunca disfraza un fallo de API', async () => {
	const w=worker();await w.ejecutar('install');w.sinRed=true;
	const offline=await w.solicitar('/gastos/nuevo','GET','navigate')!;
	assert.equal(offline.status,503);assert.equal(offline.headers.get('Cache-Control'),'no-store');
	assert.equal(await offline.text(),'Pantalla pública sin datos');
	await assert.rejects(w.solicitar('/api/saldo','GET','navigate')!,/Sin conexión/);
	w.sinRed=false;
	assert.equal(await (await w.solicitar('/gastos/nuevo','GET','navigate')!).text(),'respuesta de red');
});

test('escrituras, orígenes externos y bundles quedan sin interceptar; no hay reenvíos al recuperar la red', async () => {
	const w=worker();await w.ejecutar('install');const n=w.peticiones.length;
	for(const method of ['POST','PUT','PATCH','DELETE','HEAD','OPTIONS']) {
		assert.equal(w.solicitar('/api/gastos',method),undefined);
		assert.equal(w.solicitar('/login',method,'navigate'),undefined);
	}
	assert.equal(w.solicitar('https://otro.example/'),undefined);assert.equal(w.solicitar('/_astro/script.js'),undefined);
	w.sinRed=true;w.sinRed=false;await w.ejecutar('activate');
	assert.equal(w.peticiones.length,n);
});

test('solo URLs estáticas exactas usan la caché; variantes y rangos nunca se guardan', async () => {
	const w=worker();await w.ejecutar('install');w.sinRed=true;
	assert.equal((await w.solicitar('/icons/icon-192.png')!).headers.get('Content-Type'),'image/png');
	await assert.rejects(w.solicitar('/icons/icon-192.png?privado=1')!,/Sin conexión/);
	await assert.rejects(w.solicitar('/offline?sesion=1')!,/Sin conexión/);
	await assert.rejects(w.solicitar('/icons/icon-192.png','GET','cors',{Range:'bytes=0-10'})!,/Sin conexión/);
});
