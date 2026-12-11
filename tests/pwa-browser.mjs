// Revisión PWA acotada sobre el build real: sin credenciales, PostgreSQL ni mutaciones reales.
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';

const output=resolve('.astro/pwa-review');mkdirSync(output,{recursive:true});
const client=resolve('dist/client'),chunks=resolve('dist/server/chunks');
const manifestLine=readFileSync('dist/server/entry.mjs','utf8').split('\n').find(l=>l.startsWith('var _manifest = deserializeManifest('));
const manifest=JSON.parse(manifestLine.slice(manifestLine.indexOf('(')+1,manifestLine.lastIndexOf(')')));
const styles=[];
function collect(value){if(!value||typeof value!=='object')return;if(Array.isArray(value.styles))for(const s of value.styles)if(s.type==='inline')styles.push(s.content);for(const c of Object.values(value))if(typeof c==='object')collect(c);}
collect(manifest);
globalThis.__pwaApi={categorias:async()=>[{id:1,nombre:'Categoría de prueba',icono:'tag',color:'#256d50',activa:true}],plantillas:async()=>[]};
registerHooks({
	resolve(specifier,context,next){if(specifier==='cloudflare:workers')return{url:'data:text/javascript,export const env={};',shortCircuit:true};return next(specifier,context);},
	load(url,context,next){
		if(/\/db_[^/]+\.mjs$/.test(url)){
			const original=readFileSync(new URL(url),'utf8');
			const llamada='return conBaseDatos((db) => trabajo(new Servicios(db, contexto, env.SESSION_SECRET, (evento) => programarNotificacion(evento, env, cfContext))));';
			assert.ok(original.includes(llamada));return{format:'module',source:original.replace(llamada,'return trabajo(globalThis.__pwaApi);'),shortCircuit:true};
		}return next(url,context);
	},
});
const routeFiles=new Map();
for(const file of readdirSync(chunks)){
	const source=readFileSync(resolve(chunks,file),'utf8');if(!source.includes('var page = () =>'))continue;
	const match=[...source.matchAll(/var \$\$file = "[^"]*\/src\/pages\/([^"\n]+)\.astro"/g)].at(-1);
	if(match)routeFiles.set(match[1],file);
}
const scripts=readdirSync(resolve(client,'_astro'));
const container=await AstroContainer.create({resolve:id=>{const base=id.split('/').at(-1).split('?')[0];const file=scripts.find(f=>f.startsWith(`${base}_`)&&f.endsWith('.js'));assert.ok(file,id);return`/_astro/${file}`;}});
// Aplica las reglas estáticas generadas por el adapter, además de su MIME por defecto.
const headers=[];let rule;
for(const line of readFileSync(resolve(client,'_headers'),'utf8').split(/\r?\n/)){
	if(line.startsWith('/')){rule={path:line,values:{}};headers.push(rule);}
	else if(rule&&/^\s+\S/.test(line)){const pos=line.indexOf(':');rule.values[line.slice(0,pos).trim()]=line.slice(pos+1).trim();}
}
let writes=0, sinRed=false;
const server=createServer(async(req,res)=>{
	try{
		// La emulación de red de la página no afecta al proceso del SW en este
		// Chrome. Cortar también el servidor simulado provoca un fallo real de fetch.
		if(sinRed){res.destroy();return;}
		const url=new URL(req.url,'http://localhost');
		if(url.pathname.startsWith('/api/')){
			res.setHeader('Cache-Control','private, no-store');res.setHeader('Content-Type','application/json');
			if(req.method!=='GET')writes++;
			res.end(JSON.stringify({prueba:'solo datos simulados'}));return;
		}
		if(['/','/login','/gastos/nuevo','/estadisticas'].includes(url.pathname)){
			const file=routeFiles.get(url.pathname==='/gastos/nuevo'?'gastos/nuevo':'login');
			const page=(await import(pathToFileURL(resolve(chunks,file)).href)).page().default;
			let html=await container.renderToString(page,{request:new Request(`http://127.0.0.1:${server.address().port}${req.url}`),locals:{session:{autenticado:true,persona:'meman'}},partial:false});
			html=html.replace('</head>',scripts.filter(f=>f.endsWith('.css')).map(f=>`<link rel="stylesheet" href="/_astro/${f}">`).join('')+`<style>${[...new Set(styles)].join('\n')}</style></head>`);
			res.setHeader('Content-Type','text/html; charset=utf-8');res.setHeader('Cache-Control','private, no-store');res.end(html);return;
		}
		const file=resolve(client,url.pathname==='/offline'?'./offline.html':`.${url.pathname}`);
		if(!file.startsWith(client+'/')&&!file.startsWith(client+'\\')){res.statusCode=404;res.end();return;}
		const body=readFileSync(file);
		res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':file.endsWith('.png')?'image/png':file.endsWith('.css')?'text/css':file.endsWith('.webmanifest')?'application/manifest+json':file.endsWith('.svg')?'image/svg+xml':'text/html');
		for(const h of headers)if(h.path.endsWith('*')?url.pathname.startsWith(h.path.slice(0,-1)):url.pathname===h.path)for(const [key,value]of Object.entries(h.values))res.setHeader(key,value);
		res.end(body);
	}catch(error){res.statusCode=500;res.end(String(error));}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base=`http://127.0.0.1:${server.address().port}`;
for(const [path,type]of [['/sw.js','application/javascript'],['/manifest.webmanifest','application/manifest+json'],['/offline','text/html']]){
	const r=await fetch(base+path);assert.equal(r.status,200);assert.ok(r.headers.get('Content-Type').startsWith(type));assert.match(r.headers.get('Cache-Control'),/no-cache/);
}
const browser=spawn(process.env.CHROME_PATH??'C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--disable-gpu','--no-first-run','--remote-debugging-port=0',`--user-data-dir=${resolve(output,`chrome-${process.pid}`)}`,'about:blank'],{windowsHide:true,stdio:['ignore','ignore','pipe']});
let socket;
try{
	const endpoint=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Chrome no inició')),15000);browser.stderr.on('data',d=>{const m=String(d).match(/DevTools listening on (ws:\/\/[^\s]+)/);if(m){clearTimeout(timer);resolve(m[1]);}});browser.on('error',reject);});
	const host=endpoint.replace('ws://','http://').replace(/\/devtools\/browser\/.*/,'');
	const targets=await(await fetch(host+'/json/list',{signal:AbortSignal.timeout(5000)})).json();
	socket=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
	await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('CDP no abrió')),10000);socket.addEventListener('open',()=>{clearTimeout(timer);resolve();},{once:true});socket.addEventListener('error',reject,{once:true});});
	let id=0;const pending=new Map();
	socket.addEventListener('message',e=>{const data=JSON.parse(e.data);if(data.id&&pending.has(data.id)){const p=pending.get(data.id);pending.delete(data.id);data.error?p.reject(data.error):p.resolve(data.result);}});
	const cdp=(method,params={})=>new Promise((resolve,reject)=>{const current=++id;const timer=setTimeout(()=>{pending.delete(current);reject(new Error(`CDP: ${method}`));},10000);pending.set(current,{resolve:r=>{clearTimeout(timer);resolve(r);},reject:e=>{clearTimeout(timer);reject(e);}});socket.send(JSON.stringify({id:current,method,params}));});
	const evaluate=async expression=>{const r=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
	async function until(expression){for(let i=0;i<80;i++){if(await evaluate(expression))return;await new Promise(r=>setTimeout(r,100));}throw new Error(`Tiempo agotado: ${expression}`);}
	async function open(path){await cdp('Page.navigate',{url:base+path});await until(`location.pathname===${JSON.stringify(path)} && document.readyState==='complete' && !!document.querySelector('main')`);}
	// Este Chrome no expone Emulation.setSafeAreaInsets. Simular los cuatro
	// insets en las variables CSS de la app comprueba sus offsets sin atribuir
	// a esta prueba la validación física de iOS/Android, que sigue siendo manual.
	let areaScript;
	async function areas(insets){
		if(areaScript)await cdp('Page.removeScriptToEvaluateOnNewDocument',{identifier:areaScript});
		const source=Object.entries(insets).map(([side,value])=>`document.documentElement.style.setProperty('--safe-${side}','${value}px')`).join(';');
		areaScript=(await cdp('Page.addScriptToEvaluateOnNewDocument',{source:`document.addEventListener('DOMContentLoaded',()=>{${source}});`})).identifier;
		await evaluate(source);
	}
	await cdp('Page.enable');await cdp('Runtime.enable');await cdp('Network.enable');
	await cdp('Network.setBlockedURLs',{urls:['https://fonts.googleapis.com/*','https://fonts.gstatic.com/*']});
	await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
	await areas({top:59,bottom:34,left:0,right:0});
	await open('/gastos/nuevo');
	await until('!!navigator.serviceWorker.controller');
	const app=await cdp('Page.getAppManifest');assert.deepEqual(app.errors,[]);assert.equal(JSON.parse(app.data).display,'standalone');
	assert.equal(await evaluate("document.querySelector('meta[name=theme-color]').content"),'#f7f8f5');
	await evaluate("document.querySelector('#boton-tema').click()");
	assert.equal(await evaluate("document.querySelector('meta[name=theme-color]').content"),'#151d19');
	const safe=await evaluate(`(()=>{const h=document.querySelector('.encabezado'),n=document.querySelector('.nav-movil'),b=document.querySelector('#guardar-gasto');return{top:parseFloat(getComputedStyle(h).paddingTop),bottom:parseFloat(getComputedStyle(n).paddingBottom),button:b.getBoundingClientRect().bottom,nav:n.getBoundingClientRect().top,width:document.documentElement.scrollWidth};})()`);
	assert.equal(safe.top,59);assert.ok(safe.bottom>=42);assert.ok(safe.button<safe.nav);assert.ok(safe.width<=390);
	const shot=await cdp('Page.captureScreenshot',{format:'png'});writeFileSync(resolve(output,'mobile-safe-areas.png'),Buffer.from(shot.data,'base64'));
	await cdp('Emulation.setDeviceMetricsOverride',{width:844,height:390,deviceScaleFactor:1,mobile:true});
	await areas({top:0,bottom:21,left:59,right:59});
	assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true);
	assert.ok(await evaluate("parseFloat(getComputedStyle(document.querySelector('.encabezado')).paddingLeft)>=59"));
	// Comprueba el contenido del icono maskable, incluyendo todos los píxeles antialias.
	assert.equal(await evaluate(`(async()=>{const img=new Image();img.src='/icons/icon-maskable-512.png';await img.decode();const c=document.createElement('canvas');c.width=c.height=512;const x=c.getContext('2d');x.drawImage(img,0,0);const p=x.getImageData(0,0,512,512).data;for(let y=0;y<512;y++)for(let x=0;x<512;x++){const i=(y*512+x)*4;if(p[i+3]!==255)return false;if((p[i]!==234||p[i+1]!==242||p[i+2]!==233)&&Math.hypot(x-255.5,y-255.5)>512*.4)return false;}return true;})()`),true);
	await evaluate("fetch('/api/saldo').then(r=>r.json())");
	await evaluate("fetch('/api/gastos',{method:'POST',body:'simulado'})");assert.equal(writes,1);
	const claves=await evaluate('(async()=>{const names=await caches.keys();return(await Promise.all(names.map(async n=>(await(await caches.open(n)).keys()).map(r=>new URL(r.url).pathname)))).flat().sort();})()');
	assert.deepEqual(claves,['/icons/apple-touch-icon.png','/icons/icon-192.png','/icons/icon-512.png','/icons/icon-maskable-512.png','/offline'].sort());
	sinRed=true;
	await cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
	assert.equal(await evaluate("fetch('/api/saldo').then(()=>false,()=>true)"),true);
	assert.equal(await evaluate("fetch('/api/gastos',{method:'POST',body:'no reenviar'}).then(()=>false,()=>true)"),true);
	await evaluate(`document.querySelector('.nav-escritorio a[href="/estadisticas"]').click()`);
	await until("location.pathname==='/estadisticas' && !!document.querySelector('#reintentar')");
	assert.match(await evaluate('document.body.textContent'),/Necesitas conexión/);
	assert.equal(await evaluate("document.querySelector('meta[name=theme-color]').content"),'#151d19');
	sinRed=false;
	await cdp('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
	await evaluate("document.querySelector('#reintentar').click()");
	await until("!!document.querySelector('#form-login') && !document.querySelector('#reintentar')");
	assert.equal(writes,1,'No se reenvían escrituras al reconectar');
	assert.equal(await evaluate("document.querySelector('meta[name=theme-color]').content"),'#151d19');
	console.log('PWA: manifest válido; SW instalado; solo cinco recursos públicos en Cache Storage; offline/API/escrituras sin reenvío; temas y áreas seguras verticales/laterales correctos.');
}finally{socket?.close();browser.kill();server.closeAllConnections();server.close();}
