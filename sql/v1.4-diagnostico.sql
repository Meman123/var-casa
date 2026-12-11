-- Ejecutar ANTES de migrar, en pgAdmin. Solo lectura; guardar todos los resultados.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;

-- Verificar tipos, restricciones y triggers reales antes de aprobar la migración.
SELECT table_name,column_name,data_type,numeric_precision,numeric_scale,is_nullable
FROM information_schema.columns WHERE table_schema='public'
AND table_name IN ('gastos','pagos_saldo','plantilla_conceptos') ORDER BY table_name,ordinal_position;
SELECT conrelid::regclass AS tabla,conname,pg_get_constraintdef(oid) AS definicion
FROM pg_constraint WHERE conrelid IN ('public.gastos'::regclass,'public.pagos_saldo'::regclass,'public.plantilla_conceptos'::regclass);
SELECT tgrelid::regclass AS tabla,tgname,pg_get_triggerdef(oid) AS definicion
FROM pg_trigger WHERE NOT tgisinternal AND tgrelid IN ('public.gastos'::regclass,'public.pagos_saldo'::regclass);

-- Filas y propuesta EXPLÍCITA (no se aplica): half-up al peso más cercano.
SELECT id,fecha,monto,round(monto) AS propuesto,round(monto)-monto AS variacion
FROM public.gastos WHERE monto<>trunc(monto) ORDER BY fecha,id;
SELECT id,fecha,de_quien,a_quien,monto,round(monto) AS propuesto,round(monto)-monto AS variacion
FROM public.pagos_saldo WHERE monto<>trunc(monto) ORDER BY fecha,id;
SELECT id,categoria_id,nombre,precio_unitario,round(precio_unitario) AS propuesto,
round(precio_unitario)-precio_unitario AS variacion FROM public.plantilla_conceptos
WHERE precio_unitario<>trunc(precio_unitario) ORDER BY id;

-- Detalles históricos: aceptar strings o números JSON; reportar también estructura inválida.
WITH detalles AS (
 SELECT g.id,d.ordinality AS linea,d.item,
 CASE WHEN d.item->>'precio_unitario' ~ '^\d+(\.\d+)?$' THEN (d.item->>'precio_unitario')::numeric END AS precio,
 CASE WHEN d.item->>'subtotal' ~ '^\d+(\.\d+)?$' THEN (d.item->>'subtotal')::numeric END AS subtotal
 FROM public.gastos g CROSS JOIN LATERAL jsonb_array_elements(
 CASE WHEN jsonb_typeof(detalle_plantilla)='array' THEN detalle_plantilla ELSE '[null]'::jsonb END
 ) WITH ORDINALITY d(item,ordinality) WHERE detalle_plantilla IS NOT NULL
)
SELECT *,round(precio) AS precio_propuesto,
 CASE WHEN item->>'cantidad' ~ '^\d+$' THEN round(precio)*(item->>'cantidad')::numeric END AS subtotal_propuesto
FROM detalles WHERE precio IS NULL OR subtotal IS NULL OR precio<>trunc(precio) OR subtotal<>trunc(subtotal);

SELECT (SELECT count(*) FROM public.gastos WHERE monto<>trunc(monto)) AS gastos_fraccionarios,
 (SELECT count(*) FROM public.pagos_saldo WHERE monto<>trunc(monto)) AS transferencias_fraccionarias,
 (SELECT count(*) FROM public.plantilla_conceptos WHERE precio_unitario<>trunc(precio_unitario)) AS precios_fraccionarios;

WITH detalles AS (
 SELECT g.id,d.item,
 CASE WHEN d.item->>'precio_unitario' ~ '^\d+(\.\d+)?$' THEN (d.item->>'precio_unitario')::numeric END AS precio,
 CASE WHEN d.item->>'subtotal' ~ '^\d+(\.\d+)?$' THEN (d.item->>'subtotal')::numeric END AS subtotal
 FROM public.gastos g CROSS JOIN LATERAL jsonb_array_elements(
 CASE WHEN jsonb_typeof(detalle_plantilla)='array' THEN detalle_plantilla ELSE '[null]'::jsonb END
 ) d(item) WHERE detalle_plantilla IS NOT NULL
)
SELECT count(*) FILTER (WHERE precio<>trunc(precio) OR subtotal<>trunc(subtotal)) AS lineas_fraccionarias,
 count(DISTINCT id) FILTER (WHERE precio<>trunc(precio) OR subtotal<>trunc(subtotal)) AS gastos_con_detalle_fraccionario,
 count(DISTINCT id) FILTER (WHERE precio IS NULL OR subtotal IS NULL) AS gastos_con_detalle_invalido FROM detalles;

-- Propuestas que producirían cero: requieren decisión individual, nunca se aplican.
SELECT 'gasto' AS entidad,id,monto FROM public.gastos WHERE round(monto)<=0
UNION ALL SELECT 'transferencia',id,monto FROM public.pagos_saldo WHERE round(monto)<=0
UNION ALL SELECT 'plantilla_concepto',id,precio_unitario FROM public.plantilla_conceptos WHERE round(precio_unitario)<=0;

-- Comparación de saldos globales. Positivo: Paula debe a Meman; negativo: Meman debe a Paula.
-- La proyección redondea montos de gastos/transferencias, NO normaliza snapshots.
-- Si hay fracciones, es una propuesta pendiente, no un resultado aprobado.
WITH base AS (
 SELECT *,round(monto) AS pesos,
 CASE WHEN pagado_por='meman' OR (pagado_por='conjunto' AND extract(day FROM fecha)::int%2=0) THEN true ELSE false END AS favorece_meman
 FROM public.gastos
), resueltos AS (
 SELECT *,floor(pesos*split_meman/100)
 + CASE WHEN mod(pesos*split_meman,100)>50 OR (mod(pesos*split_meman,100)=50 AND favorece_meman) THEN 1 ELSE 0 END AS responsabilidad,
 CASE pagado_por WHEN 'meman' THEN pesos WHEN 'paya' THEN 0
 ELSE floor(pesos/2)+CASE WHEN mod(pesos,2)=1 AND favorece_meman THEN 1 ELSE 0 END END AS desembolso,
 CASE pagado_por WHEN 'meman' THEN monto WHEN 'paya' THEN 0 ELSE round(monto/2,2) END-round(monto*split_meman/100,2) AS diferencia_anterior
 FROM base
), saldos AS (
 SELECT coalesce(sum(diferencia_anterior),0)+(SELECT coalesce(sum(CASE de_quien WHEN 'meman' THEN monto ELSE -monto END),0) FROM public.pagos_saldo) AS actual,
 coalesce(sum(desembolso-responsabilidad),0)+(SELECT coalesce(sum(CASE de_quien WHEN 'meman' THEN round(monto) ELSE -round(monto) END),0) FROM public.pagos_saldo) AS propuesto,
 count(*) FILTER (WHERE desembolso-responsabilidad<>diferencia_anterior) AS gastos_con_impacto
 FROM resueltos
)
SELECT actual AS saldo_global_actual,propuesto AS saldo_global_propuesto,propuesto-actual AS variacion,gastos_con_impacto FROM saldos;

-- Impacto por gasto de recalcular el total desde precios históricos normalizados.
-- Revisar además de la proyección anterior: ambos totales pueden diferir.
WITH detalle AS (
 SELECT id,monto,sum(round((d->>'precio_unitario')::numeric)*(d->>'cantidad')::numeric) AS total_propuesto
 FROM public.gastos CROSS JOIN LATERAL jsonb_array_elements(
 CASE WHEN jsonb_typeof(detalle_plantilla)='array' THEN detalle_plantilla ELSE '[]'::jsonb END) d
 WHERE d->>'precio_unitario' ~ '^\d+(\.\d+)?$' AND d->>'cantidad' ~ '^\d+$'
 GROUP BY id,monto
)
SELECT *,total_propuesto-monto AS variacion FROM detalle WHERE total_propuesto<>monto;
COMMIT;
