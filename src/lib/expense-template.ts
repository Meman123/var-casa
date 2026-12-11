import { ErrorSolicitud } from './client';
import { calcularPlantilla, descripcionPlantilla, fuenteActual, MAX_CANTIDAD } from './templates';
import { formatearMonto } from './format';
import type { DetallePlantilla, PlantillaCategoria, SeleccionConcepto } from './types';

/** Contadores dentro del formulario existente; el servidor vuelve a validar y calcular. */
export function iniciarPlantillaGasto(form: HTMLFormElement) {
	const panel = form.querySelector<HTMLElement>('.campos-plantilla')!;
	const catalogos: PlantillaCategoria[] = JSON.parse(panel.dataset.plantillas ?? '[]');
	const historico: DetallePlantilla[] | null = JSON.parse(panel.dataset.historico ?? 'null');
	const categoriaOriginal = Number(panel.dataset.categoriaOriginal);
	const categoria = form.elements.namedItem('categoria_id') as HTMLSelectElement;
	const monto = form.elements.namedItem('monto') as HTMLInputElement;
	const descripcion = form.elements.namedItem('descripcion') as HTMLInputElement;
	const lista = panel.querySelector<HTMLElement>('.conceptos-contadores')!;
	const cambiar = panel.querySelector<HTMLButtonElement>('.cambiar-modo-plantilla')!;
	const aviso = panel.querySelector<HTMLElement>('.aviso-precios')!;
	const guardar = form.querySelector<HTMLButtonElement>('#guardar-gasto')!;
	let modo: 'manual' | 'actual' | 'historico' = historico ? 'historico' : form.dataset.id ? 'manual' : 'actual';
	let catAnterior = categoria.value, cantidades = new Map<number, number>();
	let automatico = !descripcion.value || (historico !== null && descripcion.value === descripcionPlantilla(historico));
	let ultimaDescripcion = historico ? descripcionPlantilla(historico) : '';
	let confirmar = false, catalogoRetirado = false;
	const actual = () => catalogos.find(c => c.categoria_id === Number(categoria.value));
	const fuente = () => modo === 'historico' ? historico ?? [] : fuenteActual(actual()?.conceptos ?? []);
	if (historico) cantidades = new Map(historico.map(c => [c.concepto_id,c.cantidad]));
	const seleccion = (): SeleccionConcepto[] => fuente().map(c => ({ concepto_id: c.concepto_id, cantidad: cantidades.get(c.concepto_id) ?? 0 }));
	function actualizar() {
		if (modo === 'manual') return;
		let total = '0.00';
		try { total = calcularPlantilla(seleccion(), fuente()).monto; monto.setCustomValidity(''); }
		catch (error) { monto.setCustomValidity(error instanceof Error ? error.message : 'Revisa las cantidades.'); }
		monto.value = total.replace(/\.0+$/, '');
		ultimaDescripcion = descripcionPlantilla(fuente().map(c => ({ nombre: c.nombre, cantidad: cantidades.get(c.concepto_id) ?? 0 })));
		if (automatico) descripcion.value = ultimaDescripcion;
		panel.querySelector('.total-plantilla strong')!.textContent = formatearMonto(total);
		monto.dispatchEvent(new Event('input', { bubbles: true }));
	}
	function dibujar() {
		const disponible = catalogoRetirado || Boolean(actual()?.conceptos.length) || (Number(categoria.value) === categoriaOriginal && Boolean(historico));
		if (!disponible) modo = 'manual';
		panel.hidden = !disponible;
		panel.querySelector<HTMLElement>('.plantilla-calculada')!.hidden = modo === 'manual';
		panel.querySelector<HTMLElement>('.aviso-modo')!.hidden = modo !== 'manual';
		panel.querySelector('.plantilla-contexto')!.textContent = modo === 'historico' ? 'Precios guardados con este gasto. Puedes ajustar las cantidades.' : catalogoRetirado ? 'Ya no hay conceptos activos. Introduce un monto manual o cambia de categoría.' : 'Elige las cantidades. El total se calcula automáticamente.';
		cambiar.textContent = modo === 'manual' ? 'Usar plantilla de categoría' : 'Introducir monto manualmente';
		monto.readOnly = modo !== 'manual'; monto.setCustomValidity('');
		lista.replaceChildren();
		if (modo === 'manual') return;
		for (const concepto of fuente()) {
			const fila = document.createElement('div'); fila.className = 'concepto-contador';
			const nombre = document.createElement('label'); nombre.className = 'concepto-nombre'; nombre.textContent = concepto.nombre;
			const precio = document.createElement('small'); precio.textContent = `${formatearMonto(concepto.precio_unitario)} / unidad`; nombre.append(precio);
			const controles = document.createElement('div'); controles.className = 'contador-cantidad';
			const input = document.createElement('input'); input.type = 'number'; input.inputMode = 'numeric'; input.min = '0'; input.max = String(MAX_CANTIDAD); input.step = '1'; input.required = true;
			input.id = `cantidad-${concepto.concepto_id}`; input.value = String(cantidades.get(concepto.concepto_id) ?? 0); nombre.htmlFor = input.id;
			input.addEventListener('input', () => { cantidades.set(concepto.concepto_id, input.validity.valid && input.value !== '' ? input.valueAsNumber : NaN); actualizar(); });
			for (const delta of [-1,1]) {
				const boton = document.createElement('button'); boton.type = 'button'; boton.textContent = delta === 1 ? '+' : '−'; boton.setAttribute('aria-label', `${delta === 1 ? 'Aumentar' : 'Disminuir'} ${concepto.nombre}`);
				boton.addEventListener('click', () => { const cantidad = Math.max(0,Math.min(MAX_CANTIDAD,(Number.isFinite(input.valueAsNumber) ? input.valueAsNumber : 0)+delta)); input.value = String(cantidad); cantidades.set(concepto.concepto_id,cantidad); actualizar(); });
				if (delta < 0) controles.append(boton,input); else controles.append(boton);
			}
			fila.append(nombre,controles); lista.append(fila);
		}
		actualizar();
	}
	descripcion.addEventListener('input', () => { automatico = false; });
	cambiar.addEventListener('click', () => {
		if (modo !== 'manual') { modo = 'manual'; automatico = false; }
		else { modo = historico && Number(categoria.value) === categoriaOriginal ? 'historico' : 'actual'; cantidades = new Map(modo === 'historico' ? historico!.map(c => [c.concepto_id,c.cantidad]) : []); automatico = !descripcion.value || descripcion.value === ultimaDescripcion; }
		aviso.hidden = true; confirmar = false; guardar.querySelector('span')!.textContent = form.dataset.id ? 'Guardar cambios' : 'Guardar gasto'; dibujar();
	});
	categoria.addEventListener('change', () => {
		if (historico && Number(catAnterior) === categoriaOriginal && !confirm('¿Cambiar la categoría? El desglose anterior se sustituirá por el de la nueva categoría o por un monto manual.')) { categoria.value = catAnterior; return; }
		const estabaCalculado = modo !== 'manual';
		catAnterior = categoria.value; cantidades.clear(); modo = actual()?.conceptos.length ? 'actual' : 'manual';
		if (estabaCalculado) { monto.value = ''; if (automatico) descripcion.value = ''; }
		aviso.hidden = true; confirmar = false; catalogoRetirado = false; guardar.querySelector('span')!.textContent = form.dataset.id ? 'Guardar cambios' : 'Guardar gasto'; dibujar();
	});
	dibujar();
	return {
		validar() {
			if (modo === 'manual') return;
			// Los campos readonly no participan en la validación nativa del navegador.
			calcularPlantilla(seleccion(), fuente());
		},
		cuerpo() { return modo === 'manual' ? null : { modo, conceptos: seleccion().filter(c => c.cantidad > 0), ...(modo === 'actual' ? { revision: actual()?.revision } : {}) }; },
		conflicto(error: unknown) {
			if (!(error instanceof ErrorSolicitud) || error.codigo !== 'plantilla_actualizada' || !error.plantilla) return false;
			const indice = catalogos.findIndex(c => c.categoria_id === error.plantilla!.categoria_id);
			if (indice >= 0) catalogos[indice] = error.plantilla; else catalogos.push(error.plantilla);
			if (Number(categoria.value) !== error.plantilla.categoria_id || modo !== 'actual') return false;
			// Solo sobreviven cantidades de conceptos todavía disponibles.
			const ids = new Set(error.plantilla.conceptos.map(c => c.id)); cantidades = new Map([...cantidades].filter(([id]) => ids.has(id)));
			confirmar = true; catalogoRetirado = error.plantilla.conceptos.length === 0; dibujar(); aviso.textContent = error.message; aviso.hidden = false; aviso.focus();
			guardar.querySelector('span')!.textContent = 'Confirmar y guardar'; return true;
		},
		etiqueta() { return confirmar ? 'Confirmar y guardar' : form.dataset.id ? 'Guardar cambios' : 'Guardar gasto'; },
	};
}
