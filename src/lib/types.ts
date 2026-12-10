export type Persona = 'meman' | 'paya';
export type Sesion = { autenticado: true; persona: Persona } | { autenticado: false; persona: null };
export interface ContextoOperacion { readonly actor: Persona; readonly origen: 'web' }
export type AccionAuditoria = 'create' | 'update' | 'delete';
export type EntidadAuditoria = 'gasto' | 'transferencia' | 'categoria';
export interface FiltrosActividad { actor?: Persona; accion?: AccionAuditoria; entidad?: EntidadAuditoria; limite: number; offset: number }
export interface EventoActividad {
	id: string;
	actor: Persona;
	accion: AccionAuditoria;
	entidad: EntidadAuditoria;
	entidad_id: number;
	datos_anteriores: Record<string, unknown> | null;
	datos_nuevos: Record<string, unknown> | null;
	origen: string;
	created_at: string;
}
export interface PaginaActividad { eventos: EventoActividad[]; limite: number; offset: number; hay_mas: boolean }
export type PagadoPor = Persona | 'conjunto';
/** Los importes viajan como decimales, nunca como floats de PostgreSQL. */
export type Dinero = string;
export interface Categoria { id: number; nombre: string; icono: string; color: string; activa: boolean }
export interface NuevoGasto {
	categoria_id: number;
	descripcion: string;
	monto: Dinero;
	fecha: string;
	pagado_por: PagadoPor;
	split_meman: string;
	split_paya: string;
}
export interface Gasto extends NuevoGasto { id: number; categoria_nombre: string; icono: string; color: string }
export interface NuevaTransferencia {
	de_quien: Persona;
	a_quien: Persona;
	monto: Dinero;
	fecha: string;
	descripcion: string | null;
}
export interface Transferencia extends NuevaTransferencia { id: number }
export interface Totales {
	total_gastado: Dinero;
	desembolso_meman: Dinero;
	desembolso_paya: Dinero;
	responsabilidad_meman: Dinero;
	responsabilidad_paya: Dinero;
}
export interface Saldo extends Totales { transferido_meman: Dinero; transferido_paya: Dinero; saldo_meman: Dinero }
export interface Distribucion { categoria_id: number; nombre: string; icono: string; color: string; total: Dinero }
export interface Periodo { mes: string; total_gastado: Dinero }
export interface Filtros { desde?: string; hasta?: string; categoria_id?: number; pagado_por?: PagadoPor; limite: number; offset: number }
export type Movimiento = { tipo: 'gasto'; datos: Gasto } | { tipo: 'transferencia'; datos: Transferencia };
