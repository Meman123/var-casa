/** Utilidades de presentación. No contienen ni sustituyen reglas financieras. */
export function rutaRegreso(valor: string | null | undefined, respaldo = '/'): string {
	if (!valor || !valor.startsWith('/') || valor.startsWith('//')) return respaldo;
	try {
		const url = new URL(valor, 'https://varcasa.local');
		return url.origin === 'https://varcasa.local' && ['/', '/movimientos', '/estadisticas', '/configuracion'].includes(url.pathname)
			? `${url.pathname}${url.search}` : respaldo;
	} catch { return respaldo; }
}
export function moverMes(mes: string, diferencia: number): string {
	const [anio, numero] = mes.split('-').map(Number);
	const indice = anio * 12 + numero - 1 + diferencia;
	const siguienteAnio = Math.floor(indice / 12);
	if (siguienteAnio < 1 || siguienteAnio > 9999) return mes;
	return `${String(siguienteAnio).padStart(4, '0')}-${String(indice % 12 + 1).padStart(2, '0')}`;
}
export type TipoMovimiento = 'todos' | 'gasto' | 'transferencia';
export function tipoMovimiento(valor: string | null): TipoMovimiento { return valor === 'gasto' || valor === 'transferencia' ? valor : 'todos'; }
