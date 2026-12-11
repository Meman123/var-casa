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
export function sumarImportes(valores: string[]): Dinero { return dinero(valores.reduce((s, v) => s + pesos(v), 0n)); }
/** NUMERIC puede devolver .00; la unidad de cálculo monetario es el peso. */
export function pesos(valor: string): bigint {
	if (!/^-?\d+(\.0+)?$/.test(valor)) throw new Error('Usa pesos enteros.');
	return BigInt(valor.split('.')[0]);
}
export function dinero(valor: bigint): Dinero { return `${valor}.00`; }
export interface RepartoGasto { monto: string; pagado_por: PagadoPor; split_meman: string; fecha: string }
export interface GrupoGasto {
	monto: string; pagado_por: PagadoPor; fecha: string;
	responsabilidad_meman: string; responsabilidad_paya: string; cantidad?: string;
}
export interface GrupoTransferencia { de_quien: Persona; monto: string }
/**
 * Resto mayor entre dos personas. El pagador desempata; para conjunto,
 * el día par favorece a Meman y el impar a Paula (fecha funcional del gasto).
 */
export function repartirPesos(monto: bigint, porcentaje: string, pagador: PagadoPor, fecha: string): [bigint,bigint] {
	const puntos = centavos(porcentaje);
	if (monto < 0n || puntos < 0n || puntos > 10000n || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new Error('Distribución inválida.');
	const producto = monto * puntos, resto = producto % 10000n;
	const favoreceMeman = pagador === 'meman' || (pagador === 'conjunto' && BigInt(fecha.slice(-2)) % 2n === 0n);
	const meman = producto / 10000n + (resto > 5000n || (resto === 5000n && favoreceMeman) ? 1n : 0n);
	return [meman,monto-meman];
}
/** Solo para escrituras financieras y vista previa; las lecturas usan lo persistido. */
export function resolverResponsabilidades(gasto: RepartoGasto) {
	const [meman,paya] = repartirPesos(pesos(gasto.monto),gasto.split_meman,gasto.pagado_por,gasto.fecha);
	return { responsabilidad_meman: dinero(meman), responsabilidad_paya: dinero(paya) };
}
export function calcularTotales(gastos: GrupoGasto[]): Totales {
	let total = 0n, desembolso = 0n, responsabilidad = 0n;
	for (const gasto of gastos) {
		const monto = pesos(gasto.monto), cantidad = BigInt(gasto.cantidad ?? '1');
		const pagado = gasto.pagado_por === 'meman' ? monto : gasto.pagado_por === 'paya' ? 0n : repartirPesos(monto,'50',gasto.pagado_por,gasto.fecha)[0];
		const responsable = pesos(gasto.responsabilidad_meman);
		if (responsable < 0n || pesos(gasto.responsabilidad_paya) < 0n || responsable + pesos(gasto.responsabilidad_paya) !== monto) throw new Error('Responsabilidades persistidas inválidas.');
		total += monto * cantidad;
		desembolso += pagado * cantidad;
		responsabilidad += responsable * cantidad;
	}
	return { total_gastado: dinero(total), desembolso_meman: dinero(desembolso), desembolso_paya: dinero(total - desembolso), responsabilidad_meman: dinero(responsabilidad), responsabilidad_paya: dinero(total - responsabilidad) };
}
export function calcularSaldo(gastos: GrupoGasto[], pagos: GrupoTransferencia[]): Saldo {
	const totales = calcularTotales(gastos);
	let enviado = 0n, recibido = 0n;
	for (const pago of pagos) {
		if (pago.de_quien === 'meman') enviado += pesos(pago.monto);
		else recibido += pesos(pago.monto);
	}
	return { ...totales, transferido_meman: dinero(enviado), transferido_paya: dinero(recibido), saldo_meman: dinero(pesos(totales.desembolso_meman) - pesos(totales.responsabilidad_meman) + enviado - recibido) };
}

/** Porcentaje de presentación, redondeado a dos decimales sin floats monetarios. */
export function porcentajeResponsabilidad(parte: string, total: string): string {
	const divisor = pesos(total);
	return divisor === 0n ? '0.00' : decimal((pesos(parte)*10000n+divisor/2n)/divisor);
}
