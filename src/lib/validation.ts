import { AppError } from './errors.ts';
import { centavos, decimal } from './finance.ts';
import { fechaHoy } from './format.ts';
import type { AccionAuditoria, EntidadAuditoria, Filtros, FiltrosActividad, NuevaTransferencia, NuevoGasto, PagadoPor, Persona } from './types.ts';

export function objeto(valor: unknown): Record<string, unknown> {
	if (!valor || typeof valor !== 'object' || Array.isArray(valor)) throw new AppError('Se requiere un objeto JSON.');
	return valor as Record<string, unknown>;
}
export function texto(valor: unknown, campo: string, maximo: number): string {
	if (typeof valor !== 'string' || !valor.trim() || [...valor.trim()].length > maximo) throw new AppError(`${campo}: valor requerido, máximo ${maximo} caracteres.`);
	return valor.trim();
}
export function idValido(valor: unknown): number {
	if ((typeof valor !== 'string' && typeof valor !== 'number') || !/^\d+$/.test(String(valor))) throw new AppError('ID inválido.');
	const id = Number(valor);
	if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647) throw new AppError('ID inválido.');
	return id;
}
function porcentaje(valor: unknown, campo: string, maximo = 10000n, permitirCero = true): string {
	if ((typeof valor !== 'string' && typeof valor !== 'number') || !/^\d{1,10}(\.\d{1,2})?$/.test(String(valor))) throw new AppError(`${campo}: usa un decimal con hasta dos cifras decimales.`);
	const cents = centavos(String(valor));
	if (cents < (permitirCero ? 0n : 1n) || cents > maximo) throw new AppError(`${campo}: fuera del rango permitido.`);
	return decimal(cents);
}
export function importe(valor: unknown, campo = 'Monto'): string {
	if ((typeof valor !== 'string' && typeof valor !== 'number') || !/^\d{1,10}(\.0{1,2})?$/.test(String(valor))) throw new AppError(`${campo}: usa pesos enteros, sin fracciones.`);
	const monto = BigInt(String(valor).split('.')[0]);
	if (monto <= 0n || monto > 9999999999n) throw new AppError(`${campo}: fuera del rango permitido.`);
	return `${monto}.00`;
}
export function fechaValida(valor: unknown): string {
	if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor) || valor < '0001-01-01' || valor > '9999-12-31') throw new AppError('Fecha inválida (YYYY-MM-DD).');
	const fecha = new Date(`${valor}T12:00:00Z`);
	if (!Number.isFinite(fecha.getTime()) || fecha.toISOString().slice(0, 10) !== valor) throw new AppError('Fecha inexistente.');
	return valor;
}
export function mesValido(valor: unknown): string {
	if (typeof valor !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(valor) || valor.startsWith('0000')) throw new AppError('Mes inválido (YYYY-MM).');
	return valor;
}
function persona(valor: unknown): Persona {
	if (valor !== 'meman' && valor !== 'paya') throw new AppError('Persona inválida.');
	return valor;
}
export function pagador(valor: unknown): PagadoPor { return valor === 'conjunto' ? valor : persona(valor); }
export function validarBaseGasto(valor: unknown): Omit<NuevoGasto, 'monto'> {
	const b = objeto(valor);
	const split_meman = porcentaje(b.split_meman ?? '50', 'Porcentaje Meman');
	const split_paya = porcentaje(b.split_paya ?? decimal(10000n - centavos(split_meman)), 'Porcentaje Paula');
	if (centavos(split_meman) + centavos(split_paya) !== 10000n) throw new AppError('La división debe sumar 100%.');
	return { categoria_id: idValido(b.categoria_id), descripcion: texto(b.descripcion, 'Descripción', 255), fecha: fechaValida(b.fecha ?? fechaHoy()), pagado_por: pagador(b.pagado_por), split_meman, split_paya };
}
export function validarGasto(valor: unknown): NuevoGasto { return { ...validarBaseGasto(valor), monto: importe(objeto(valor).monto) }; }
export function validarTransferencia(valor: unknown): NuevaTransferencia {
	const b = objeto(valor);
	const de_quien = persona(b.de_quien), a_quien = persona(b.a_quien);
	if (de_quien === a_quien) throw new AppError('El origen y el destino deben ser diferentes.');
	return { de_quien, a_quien, monto: importe(b.monto), fecha: fechaValida(b.fecha ?? fechaHoy()), descripcion: b.descripcion == null || b.descripcion === '' ? null : texto(b.descripcion, 'Descripción', 255) };
}
export function validarCategoria(valor: unknown) {
	const b = objeto(valor);
	if (b.activa !== undefined && typeof b.activa !== 'boolean') throw new AppError('Activa debe ser booleano.');
	const icono = b.icono == null || b.icono === '' ? null : texto(b.icono, 'Icono', 50);
	const color = b.color == null || b.color === '' ? null : texto(b.color, 'Color', 20);
	if (icono && !/^[a-z0-9-]+$/.test(icono)) throw new AppError('Icono inválido.');
	if (color && !/^#[\da-f]{6}$/i.test(color)) throw new AppError('Usa un color hexadecimal #RRGGBB.');
	return { nombre: texto(b.nombre, 'Nombre', 100), icono, color, activa: b.activa ?? true };
}
export function filtros(params: URLSearchParams): Filtros {
	let desde = params.has('desde') ? fechaValida(params.get('desde')) : undefined;
	let hasta = params.has('hasta') ? fechaValida(params.get('hasta')) : undefined;
	if (params.has('mes')) {
		const mes = mesValido(params.get('mes'));
		const [anio, numero] = mes.split('-').map(Number);
		const dias = new Date(Date.UTC(anio < 100 ? anio + 400 : anio, numero, 0)).getUTCDate();
		const inicio = `${mes}-01`, fin = `${mes}-${dias}`;
		desde = desde && desde > inicio ? desde : inicio;
		hasta = hasta && hasta < fin ? hasta : fin;
	}
	if (desde && hasta && desde > hasta) throw new AppError('El inicio debe ser anterior al final.');
	const limite = params.has('limite') ? Number(params.get('limite')) : 100;
	const offset = params.has('offset') ? Number(params.get('offset')) : 0;
	if (!Number.isInteger(limite) || limite < 1 || limite > 200 || !Number.isSafeInteger(offset) || offset < 0) throw new AppError('Paginación inválida: límite de 1 a 200 y offset no negativo.');
	return { desde, hasta, categoria_id: params.has('categoria_id') ? idValido(params.get('categoria_id')) : undefined, pagado_por: params.has('pagado_por') ? pagador(params.get('pagado_por')) : undefined, limite, offset };
}

export function filtrosActividad(params: URLSearchParams): FiltrosActividad {
	function opcion<T extends string>(campo: string, permitidos: readonly T[]): T | undefined {
		if (!params.has(campo)) return undefined;
		const valor = params.get(campo);
		if (!permitidos.includes(valor as T)) throw new AppError(`Filtro de ${campo} inválido.`);
		return valor as T;
	}
	const limiteTexto = params.get('limite') ?? '25', offsetTexto = params.get('offset') ?? '0';
	const limite = Number(limiteTexto), offset = Number(offsetTexto);
	if (!/^\d+$/.test(limiteTexto) || !/^\d+$/.test(offsetTexto) || !Number.isInteger(limite) || limite<1 || limite>100 || !Number.isSafeInteger(offset) || offset<0) throw new AppError('Paginación inválida: límite de 1 a 100 y offset no negativo.');
	return { actor: opcion<Persona>('actor',['meman','paya']), accion: opcion<AccionAuditoria>('accion',['create','update','delete']), entidad: opcion<EntidadAuditoria>('entidad',['gasto','transferencia','categoria','plantilla_concepto']), limite, offset };
}
