import { AppError } from './errors.ts';
import { centavos, decimal } from './finance.ts';
import { idValido, importe, objeto, texto } from './validation.ts';
import type { ConceptoPlantilla, DetallePlantilla, SeleccionConcepto } from './types.ts';

export const MAX_CANTIDAD = 10000;
export function validarConcepto(valor: unknown) {
	const b = objeto(valor);
	if (!Number.isInteger(b.orden ?? 0) || Number(b.orden ?? 0) < 0 || Number(b.orden ?? 0) > 2147483647) throw new AppError('Orden: usa un entero no negativo.');
	if (b.activo !== undefined && typeof b.activo !== 'boolean') throw new AppError('Activo debe ser booleano.');
	return { categoria_id: idValido(b.categoria_id), nombre: texto(b.nombre, 'Nombre', 100), precio_unitario: importe(b.precio_unitario, 'Precio unitario'), orden: Number(b.orden ?? 0), activo: b.activo ?? true };
}
export function validarSeleccion(valor: unknown): SeleccionConcepto[] {
	if (!Array.isArray(valor) || valor.length > 100) throw new AppError('Selecciona hasta 100 conceptos.');
	const ids = new Set<number>();
	return valor.map(entrada => {
		const b = objeto(entrada), concepto_id = idValido(b.concepto_id);
		if (Object.keys(b).some(k => k !== 'concepto_id' && k !== 'cantidad')) throw new AppError('Envía únicamente el concepto y su cantidad; el servidor determina el precio.');
		if (ids.has(concepto_id)) throw new AppError('No repitas conceptos.');
		ids.add(concepto_id);
		if (typeof b.cantidad !== 'number' || !Number.isInteger(b.cantidad) || b.cantidad < 0 || b.cantidad > MAX_CANTIDAD) throw new AppError(`Cantidad: usa un entero entre 0 y ${MAX_CANTIDAD}.`);
		return { concepto_id, cantidad: b.cantidad };
	});
}
/** También acepta el JSON histórico con precios numéricos; nunca consulta el catálogo. */
export function calcularPlantilla(seleccion: SeleccionConcepto[], fuente: readonly { concepto_id: number; nombre: string; precio_unitario: string | number }[]) {
	const detalle: DetallePlantilla[] = [];
	let total = 0n;
	for (const item of seleccion) {
		const concepto = fuente.find(c => c.concepto_id === item.concepto_id);
		if (!concepto) throw new AppError('Un concepto no pertenece a esta categoría o ya no está disponible.');
		const precio = importe(concepto.precio_unitario, 'Precio unitario');
		if (!item.cantidad) continue;
		const subtotal = centavos(precio) * BigInt(item.cantidad);
		total += subtotal;
		if (total > 999999999999n) throw new AppError('El total supera el monto permitido.');
		detalle.push({ concepto_id: concepto.concepto_id, nombre: concepto.nombre, cantidad: item.cantidad, precio_unitario: concepto.precio_unitario, subtotal: decimal(subtotal) });
	}
	if (total <= 0n) throw new AppError('Selecciona al menos un concepto con cantidad mayor que cero.');
	return { detalle, monto: decimal(total) };
}
export function fuenteActual(conceptos: ConceptoPlantilla[]) { return conceptos.map(c => ({ concepto_id: c.id, nombre: c.nombre, precio_unitario: c.precio_unitario })); }
export function descripcionPlantilla(detalle: readonly { nombre: string; cantidad: number }[]) {
	return [...detalle.filter(d => d.cantidad > 0).map(d => `${d.cantidad} × ${d.nombre}`).join(', ')].slice(0, 255).join('');
}
