/** Toda modificación, incluido login/logout, exige el origen exacto. */
export function origenPermitido(request: Request): boolean {
	if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return true;
	const origin = request.headers.get('Origin');
	if (!origin || origin === 'null') return false;
	try {
		return new URL(origin).origin === new URL(request.url).origin && request.headers.get('Sec-Fetch-Site') !== 'cross-site';
	} catch { return false; }
}
export async function passwordValida(password: string, esperado: string, secreto: string): Promise<boolean> {
	const encoder = new TextEncoder();
	const key = await crypto.subtle.importKey('raw', encoder.encode(secreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
	const firma = await crypto.subtle.sign('HMAC', key, encoder.encode(esperado));
	return crypto.subtle.verify('HMAC', key, firma, encoder.encode(password));
}
