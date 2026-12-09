import type { Dinero, PagadoPor, Persona, Saldo, Totales } from './types.ts';

export function centavos(valor: string): bigint {
	if (!/^-?\d+(\.\d{1,2})?$/.test(valor)) throw new Error('Decimal inválido.');
	const negativo = valor.startsWith('-');
	const [entero, fraccion = ''] = valor.replace(/^-/, '').split('.');
	return (BigInt(entero) * 100n + BigInt(fraccion.padEnd(2, '0'))) * (negativo ? -1n : 1n);
}
export function decimal(valor: bigint): Dinero {
	const abs = valor < 0n ? -valor : valor;
	return `${valor < 0n ? '-' : ''}${abs / 100n}.${String(abs % 100n).padStart(2, '0')}`;
}
export function sumarImportes(valores: string[]): Dinero { return decimal(valores.reduce((s, v) => s + centavos(v), 0n)); }
export interface GrupoGasto { monto: string; pagado_por: PagadoPor; split_meman: string; cantidad?: string }
export interface GrupoTransferencia { de_quien: Persona; monto: string }
/**
 * Half-up POR GASTO a dos decimales. Meman recibe el céntimo indivisible y
 * Paula el complemento: ambos importes siempre suman el gasto.
 * Agrupar gastos idénticos y multiplicar después conserva este redondeo.
 */
export function calcularTotales(gastos: GrupoGasto[]): Totales {
	let total = 0n, desembolso = 0n, responsabilidad = 0n;
	for (const gasto of gastos) {
		const monto = centavos(gasto.monto), cantidad = BigInt(gasto.cantidad ?? '1');
		const pagado = gasto.pagado_por === 'meman' ? monto : gasto.pagado_por === 'paya' ? 0n : (monto + 1n) / 2n;
		const responsable = (monto * centavos(gasto.split_meman) + 5000n) / 10000n;
		total += monto * cantidad;
		desembolso += pagado * cantidad;
		responsabilidad += responsable * cantidad;
	}
	return { total_gastado: decimal(total), desembolso_meman: decimal(desembolso), desembolso_paya: decimal(total - desembolso), responsabilidad_meman: decimal(responsabilidad), responsabilidad_paya: decimal(total - responsabilidad) };
}
export function calcularSaldo(gastos: GrupoGasto[], pagos: GrupoTransferencia[]): Saldo {
	const totales = calcularTotales(gastos);
	let enviado = 0n, recibido = 0n;
	for (const pago of pagos) {
		if (pago.de_quien === 'meman') enviado += centavos(pago.monto);
		else recibido += centavos(pago.monto);
	}
	return { ...totales, transferido_meman: decimal(enviado), transferido_paya: decimal(recibido), saldo_meman: decimal(centavos(totales.desembolso_meman) - centavos(totales.responsabilidad_meman) + enviado - recibido) };
}
