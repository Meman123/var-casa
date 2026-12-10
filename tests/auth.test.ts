import test from 'node:test';
import assert from 'node:assert/strict';
import { contextoWeb, identificarPersona } from '../src/lib/auth.ts';
import { crearValorCookie, leerSesion } from '../src/lib/session.ts';
const secretos = { MEMAN_PASSWORD:'password-meman-solo-prueba', PAYA_PASSWORD:'password-paula-solo-prueba', SESSION_SECRET:'secreto-de-prueba-con-al-menos-32-caracteres' };
test('identifica ambos usuarios usando solo la contraseña; rechaza una incorrecta', async () => {
	assert.equal(await identificarPersona(secretos.MEMAN_PASSWORD,secretos),'meman');
	assert.equal(await identificarPersona(secretos.PAYA_PASSWORD,secretos),'paya');
	assert.equal(await identificarPersona('incorrecta',secretos),null);
});
test('secretos faltantes, vacíos, iguales o clave de firma corta impiden autenticar', async () => {
	for (const faltante of ['MEMAN_PASSWORD','PAYA_PASSWORD','SESSION_SECRET'] as const) {
		await assert.rejects(identificarPersona('x',{...secretos,[faltante]:undefined}), (e: unknown)=>(e as {status:number}).status===503);
		await assert.rejects(identificarPersona('x',{...secretos,[faltante]:''}));
	}
	await assert.rejects(identificarPersona(secretos.MEMAN_PASSWORD,{...secretos,PAYA_PASSWORD:secretos.MEMAN_PASSWORD}), (e: unknown)=>(e as {status:number}).status===503);
	await assert.rejects(identificarPersona('x',{...secretos,SESSION_SECRET:'corta'}));
});
test('cookies v2 conservan la identidad y rechazan identidades manipuladas', async () => {
	for (const persona of ['meman','paya'] as const) {
		const cookie=await crearValorCookie(secretos.SESSION_SECRET,persona);
		assert.deepEqual(await leerSesion(secretos.SESSION_SECRET,cookie),{autenticado:true,persona});
		assert.equal((await leerSesion(secretos.SESSION_SECRET,cookie.replace(`v2.${persona}`,`v2.${persona==='meman'?'paya':'meman'}`))).autenticado,false);
	}
	await assert.rejects(crearValorCookie(secretos.SESSION_SECRET,'admin' as 'meman'));
});
async function firmar(payload: string) {
	const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secretos.SESSION_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
	const firma=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(payload));
	return `${payload}.${Array.from(new Uint8Array(firma),b=>b.toString(16).padStart(2,'0')).join('')}`;
}
test('rechaza sesiones antiguas válidamente firmadas sin identidad y personas no permitidas', async () => {
	const expira=Date.now()+3600000;
	for (const payload of [`autenticado.${expira}`,`v2.admin.${expira}`,`v2..${expira}`]) assert.equal((await leerSesion(secretos.SESSION_SECRET,await firmar(payload))).autenticado,false);
});
test('contexto web exige una sesión validada y fija origen y actor', () => {
	assert.deepEqual(contextoWeb({autenticado:true,persona:'paya',actor:'meman',origen:'otro'}),{actor:'paya',origen:'web'});
	for (const sesion of [undefined,{autenticado:true},{autenticado:false,persona:'meman'},{autenticado:true,persona:'admin'}]) assert.throws(()=>contextoWeb(sesion), (e: unknown)=>(e as {status:number}).status===401);
});
