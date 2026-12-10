import test from 'node:test';
import assert from 'node:assert/strict';
import { origenPermitido, passwordValida } from '../src/lib/security.ts';
import { crearValorCookie, cookieEsValida } from '../src/lib/session.ts';
const secreto = 'secreto-de-prueba-con-al-menos-32-caracteres';
test('cookie firmada, adulterada y secreto distinto', async () => {
	const cookie = await crearValorCookie(secreto, 'meman');
	assert.equal(await cookieEsValida(secreto, cookie), true);
	assert.equal(await cookieEsValida(secreto, cookie + '0'), false);
	assert.equal(await cookieEsValida('otra-clave', cookie), false);
	assert.equal(await cookieEsValida(secreto, undefined), false);
});
test('rechaza cookie expirada aun con formato correcto', async () => {
	const payload = 'v2.meman.1';
	const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
	const firma = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
	const hex = Array.from(new Uint8Array(firma), b => b.toString(16).padStart(2, '0')).join('');
	assert.equal(await cookieEsValida(secreto, `${payload}.${hex}`), false);
});
test('compara contraseña exacta incluyendo Unicode', async () => {
	assert.equal(await passwordValida('contraseña', 'contraseña', secreto), true);
	assert.equal(await passwordValida('contrasena', 'contraseña', secreto), false);
});
test('modificaciones requieren origen propio; bloquea origen externo, null y ausente', () => {
	const req = (headers: Record<string,string>, method = 'POST') => new Request('https://casa.example/api/gastos', { method, headers });
	assert.equal(origenPermitido(req({ Origin: 'https://casa.example' })), true);
	for (const origin of ['https://otro.example', 'null', 'http://casa.example', 'https://casa.example.evil']) assert.equal(origenPermitido(req({ Origin: origin })), false);
	assert.equal(origenPermitido(req({})), false);
	assert.equal(origenPermitido(req({ Origin: 'https://casa.example', 'Sec-Fetch-Site': 'cross-site' })), false);
	assert.equal(origenPermitido(req({}, 'GET')), true);
});
