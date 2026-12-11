import type pg from 'pg';
import { Servicios } from '../../src/lib/services.ts';
import type { ContextoOperacion, EventoActividad } from '../../src/lib/types.ts';
import type { AlConfirmarMovimiento } from '../../src/lib/notifications.ts';
type Fila = Record<string,unknown> & { id:number };
type Tabla = 'categorias'|'gastos'|'pagos_saldo'|'plantilla_conceptos';
const tablas: Tabla[]=['categorias','gastos','pagos_saldo','plantilla_conceptos'];
/** Simula el contrato pg para probar transacciones sin abrir otra base. */
export class ClienteAuditoria {
	filas: Record<Tabla,Fila[]>={categorias:[],gastos:[],pagos_saldo:[],plantilla_conceptos:[]};
	eventos: EventoActividad[]=[];
	llamadas: {sql:string;params:unknown[]}[]=[];
	fallaAuditoria=false;
	fallaOperacion=false;
	fallaCommit=false;
	private respaldo?: { filas: Record<Tabla,Fila[]>; eventos: EventoActividad[] };
	private secuencia=0;
	api(contexto: ContextoOperacion | undefined={actor:'paya',origen:'web'}, alConfirmar?: AlConfirmarMovimiento) { return new Servicios(this as unknown as pg.Client,contexto,'firma-solo-pruebas-plantilla-32-caracteres',alConfirmar); }
	private timestamp() { return `2026-12-10T15:00:${String(++this.secuencia).padStart(2,'0')}.123456Z`; }
	private categoria(f: Fila) { return {...f,icono:f.icono??'tag',color:f.color??'#0f9d71'}; }
	private gasto(f: Fila) { const c=this.filas.categorias.find(c=>c.id===f.categoria_id)!; return {...f,monto:Number(f.monto).toFixed(2),responsabilidad_meman:Number(f.responsabilidad_meman).toFixed(2),responsabilidad_paya:Number(f.responsabilidad_paya).toFixed(2),split_meman:Number(f.split_meman).toFixed(2),split_paya:Number(f.split_paya).toFixed(2),categoria_nombre:c.nombre,icono:c.icono??'tag',color:c.color??'#0f9d71'}; }
	private pago(f: Fila) { return {...f,monto:Number(f.monto).toFixed(2)}; }
	async query(sql: string, params: unknown[]=[]): Promise<{rows: any[]}> {
		this.llamadas.push({sql,params});
		if(sql==='BEGIN'){if(this.respaldo)throw new Error('Transacción anidada');this.respaldo=structuredClone({filas:this.filas,eventos:this.eventos});return{rows:[]};}
		if(sql==='COMMIT'){if(this.fallaCommit)throw new Error('Fallo simulado de commit');this.respaldo=undefined;return{rows:[]};}
		if(sql==='ROLLBACK'){if(this.respaldo){this.filas=this.respaldo.filas;this.eventos=this.respaldo.eventos;this.respaldo=undefined;}return{rows:[]};}
		if(sql.includes('to_jsonb(registro)')) {
			if(!this.respaldo)throw new Error('Snapshot fuera de transacción');
			const tabla=tablas.find(t=>sql.includes(`public.${t} `))!;
			const fila=this.filas[tabla].find(f=>f.id===params[0]);
			return{rows:fila?[{estado:JSON.stringify(fila)}]:[]};
		}
		if(sql.startsWith('INSERT INTO public.audit_log')) {
			if(this.fallaAuditoria)throw new Error('Fallo simulado de auditoría');
			if(!this.respaldo)throw new Error('Auditoría fuera de transacción');
			this.eventos.push({id:String(this.eventos.length+1),actor:params[0],accion:params[1],entidad:params[2],entidad_id:params[3],datos_anteriores:params[4]===null?null:JSON.parse(params[4] as string),datos_nuevos:params[5]===null?null:JSON.parse(params[5] as string),origen:params[6],created_at:this.timestamp()} as EventoActividad);
			if(sql.includes('RETURNING')) {
				const evento=this.eventos.at(-1)!, datos=evento.datos_nuevos??evento.datos_anteriores!;
				const contexto:Record<string,unknown>={};
				if(evento.entidad==='gasto') {
					contexto.categoria_nombre=this.filas.categorias.find(c=>c.id===datos.categoria_id)!.nombre;
					if(evento.datos_anteriores&&evento.datos_nuevos&&evento.datos_anteriores.categoria_id!==evento.datos_nuevos.categoria_id) contexto.categoria_anterior_nombre=this.filas.categorias.find(c=>c.id===evento.datos_anteriores!.categoria_id)!.nombre;
				}
				const {id,...campos}=evento;
				return{rows:[{...campos,event_id:id,contexto}]};
			}
			return{rows:[]};
		}
		if(sql.includes('FROM public.audit_log')) {
			let eventos=[...this.eventos];
			for(const campo of ['actor','accion','entidad'] as const){const m=sql.match(new RegExp(`${campo}=\\$(\\d+)`));if(m)eventos=eventos.filter(e=>e[campo]===params[Number(m[1])-1]);}
			eventos.sort((a,b)=>b.created_at.localeCompare(a.created_at)||(BigInt(a.id)<BigInt(b.id)?1:-1));
			const [limite,offset]=params.slice(-2) as number[];
			return{rows:eventos.slice(offset,offset+limite)};
		}
		if(sql.startsWith('SELECT activa')){const c=this.filas.categorias.find(c=>c.id===params[0]);return{rows:c?[{activa:c.activa}]:[]};}
		if(/^(INSERT INTO|UPDATE|DELETE FROM) (categorias|gastos|pagos_saldo|plantilla_conceptos)/.test(sql)) {
			if(this.fallaOperacion)throw new Error('Fallo simulado de operación');
			if(!this.respaldo)throw new Error('Mutación fuera de transacción');
			const tabla=sql.match(/^(?:INSERT INTO|UPDATE|DELETE FROM) (categorias|gastos|pagos_saldo|plantilla_conceptos)/)![1] as Tabla;
			const crear=sql.startsWith('INSERT'), eliminar=sql.startsWith('DELETE'), desactivar=sql.startsWith('UPDATE categorias SET activa=FALSE');
			const id=crear?Math.max(0,...this.filas[tabla].map(f=>f.id))+1:Number(params[desactivar||eliminar?0:params.length-1]);
			let f=this.filas[tabla].find(f=>f.id===id);
			if(eliminar){this.filas[tabla]=this.filas[tabla].filter(f=>f.id!==id);return{rows:f?[{id}]:[]};}
			const campos=desactivar?['activa']:tabla==='categorias'?['nombre','icono','color','activa']:tabla==='gastos'?['categoria_id','descripcion','monto','fecha','pagado_por','split_meman','split_paya','detalle_plantilla','responsabilidad_meman','responsabilidad_paya']:tabla==='plantilla_conceptos'?['categoria_id','nombre','precio_unitario','orden','activo']:['de_quien','a_quien','monto','fecha','descripcion'];
			const valores=desactivar?[false]:params;
			const cambios=Object.fromEntries(campos.map((c,i)=>[c,c==='detalle_plantilla'?(valores[i] == null ? null : JSON.parse(valores[i] as string)):['monto','split_meman','split_paya','precio_unitario','responsabilidad_meman','responsabilidad_paya'].includes(c)?Number(valores[i]):valores[i]]));
			if(!crear&&!f)return{rows:[]};
			if(!crear&&campos.every(c=>JSON.stringify(f![c]??null)===JSON.stringify(cambios[c]??null)))return{rows:[]};
			if(crear){f={id,...cambios,created_at:this.timestamp(),...(tabla==='gastos'||tabla==='plantilla_conceptos'?{updated_at:this.timestamp()}:{})};this.filas[tabla].push(f);}
			else {Object.assign(f!,cambios);if(tabla==='gastos'||tabla==='plantilla_conceptos')f!.updated_at=this.timestamp();}
			return{rows:[tabla==='gastos'||tabla==='plantilla_conceptos'?{id}:tabla==='categorias'?this.categoria(f!):this.pago(f!)]};
		}
		if(sql.includes('AS gastos,')) {
			const mensual = sql.includes('AS tramo');
			const inicio=String(params[0]),fin=String(params[1]),corte=String(params[2]);
			const gastos=this.filas.gastos.filter(g=>!mensual||String(g.fecha)<=fin).map(g=>({...this.gasto(g),cantidad:'1',tramo:String(g.fecha)<inicio?'inicial':'periodo',vigente:String(g.fecha)<=corte}));
			const pagos=this.filas.pagos_saldo.filter(p=>!mensual||String(p.fecha)<=fin).map(p=>({...this.pago(p),tramo:String(p.fecha)<inicio?'inicial':'periodo',vigente:String(p.fecha)<=corte}));
			return{rows:[{gastos,pagos}]};
		}
		if(sql.includes('FROM pagos_saldo')&&sql.includes('BETWEEN')) {
			const hoy=String(params[0]),desde=new Date(`${hoy}T00:00:00Z`);desde.setUTCDate(desde.getUTCDate()-14);
			return{rows:this.filas.pagos_saldo.filter(p=>String(p.fecha)>=desde.toISOString().slice(0,10)&&String(p.fecha)<=hoy).sort((a,b)=>String(b.fecha).localeCompare(String(a.fecha))||b.id-a.id).slice(0,1).map(p=>this.pago(p))};
		}
		if(sql.includes('FROM gastos g')&&sql.includes('GROUP BY')) return{rows:this.filas.gastos.filter(g=>String(g.fecha)>=String(params[0])&&String(g.fecha)<=String(params[1])).map(g=>({...this.gasto(g),cantidad:'1'}))};
		if(sql.includes('FROM plantilla_conceptos')){let filas=this.filas.plantilla_conceptos.filter(c=>!params.length||c.categoria_id===params[0]);if(sql.includes('AND activo'))filas=filas.filter(c=>c.activo);return{rows:filas.sort((a,b)=>Number(a.orden)-Number(b.orden)||a.id-b.id).map(c=>({...c,precio_unitario:Number(c.precio_unitario).toFixed(2)}))};}
		if(sql.includes('FROM categorias ')&&!sql.includes('WHERE id'))return{rows:this.filas.categorias.filter(c=>!sql.includes('WHERE activa')||c.activa).map(c=>this.categoria(c))};
		if(sql.includes('FROM gastos g JOIN categorias')){const f=this.filas.gastos.find(g=>g.id===params[0]);return{rows:f?[this.gasto(f)]:[]};}
		if(sql.includes('FROM categorias WHERE id')){const f=this.filas.categorias.find(g=>g.id===params[0]);return{rows:f?[this.categoria(f)]:[]};}
		if(sql.includes('FROM pagos_saldo WHERE id')){const f=this.filas.pagos_saldo.find(g=>g.id===params[0]);return{rows:f?[this.pago(f)]:[]};}
		throw new Error(`Consulta no prevista en la prueba: ${sql}`);
	}
}
