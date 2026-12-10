import { formatearMonto, fechaHoy } from './format.ts';
import type { EventoActividad, Persona } from './types.ts';

export const nombresPersonas: Record<Persona,string> = { meman: 'Meman', paya: 'Paula' };
const fecha = new Intl.DateTimeFormat('es-CO',{timeZone:'America/Bogota',day:'numeric',month:'long',year:'numeric'});
const hora = new Intl.DateTimeFormat('es-CO',{timeZone:'America/Bogota',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export function diaActividad(instante: string): string { return fechaHoy(new Date(instante)); }
export function fechaActividad(instante: string): string { return fecha.format(new Date(instante)); }
export function horaActividad(instante: string): string { return hora.format(new Date(instante)); }
const persona = (valor: unknown) => valor==='meman' || valor==='paya' ? nombresPersonas[valor] : String(valor ?? '—');
const importe = (valor: unknown) => typeof valor==='string' || typeof valor==='number' ? formatearMonto(String(valor)) : '—';
const descripcion = (datos: Record<string,unknown>) => String(datos.descripcion || `#${datos.id ?? ''}`);

export function describirActividad(evento: EventoActividad): string {
	const antes = evento.datos_anteriores ?? {}, ahora = evento.datos_nuevos ?? {}, datos = evento.datos_nuevos ?? antes;
	if (evento.entidad==='categoria') {
		if (evento.accion==='create') return `creó la categoría “${datos.nombre}”.`;
		if (evento.accion==='delete') return `eliminó la categoría “${datos.nombre}”.`;
		if (antes.activa===true && ahora.activa===false) return `desactivó la categoría “${datos.nombre}”.`;
		if (antes.activa===false && ahora.activa===true) return `reactivó la categoría “${datos.nombre}”.`;
		if (antes.nombre!==ahora.nombre) return `cambió el nombre de la categoría “${antes.nombre}” a “${ahora.nombre}”.`;
		return `actualizó la categoría “${datos.nombre}”.`;
	}
	const verbo = evento.accion==='create' ? 'registró' : evento.accion==='update' ? 'modificó' : 'eliminó';
	const detalleMonto = evento.accion==='update' && String(antes.monto)!==String(ahora.monto)
		? `de ${importe(antes.monto)} a ${importe(ahora.monto)}` : `por ${importe(datos.monto)}`;
	if (evento.entidad==='transferencia') return `${verbo} una transferencia de ${persona(datos.de_quien)} a ${persona(datos.a_quien)} ${detalleMonto}.`;
	return `${verbo} el gasto “${descripcion(datos)}” ${detalleMonto}.`;
}

export const camposActividad: Record<string,string> = {
	id:'Identificador', categoria_id:'Categoría', nombre:'Nombre', icono:'Icono', color:'Color', activa:'Activa',
	descripcion:'Descripción', monto:'Monto', fecha:'Fecha', pagado_por:'Pagó', split_meman:'Responsabilidad de Meman', split_paya:'Responsabilidad de Paula',
	de_quien:'Transfiere', a_quien:'Recibe', created_at:'Creado', updated_at:'Actualizado',
};
export function valorActividad(campo: string, valor: unknown): string {
	if (valor===null || valor===undefined) return '—';
	if (campo==='monto') return importe(valor);
	if (campo==='pagado_por') return valor==='conjunto' ? 'Ambos' : persona(valor);
	if (campo==='de_quien' || campo==='a_quien') return persona(valor);
	if (campo==='activa') return valor ? 'Sí' : 'No';
	if (campo.startsWith('split_')) return `${Number(valor).toLocaleString('es-CO',{maximumFractionDigits:2})}%`;
	if (campo==='categoria_id') return `#${valor}`;
	if (typeof valor==='string' && (campo==='created_at' || campo==='updated_at')) return `${fechaActividad(valor)}, ${horaActividad(valor)}`;
	return typeof valor==='object' ? JSON.stringify(valor) : String(valor);
}
