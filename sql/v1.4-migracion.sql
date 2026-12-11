-- EJECUCIÓN MANUAL, una sola vez. Requiere backup y diagnóstico revisado.
-- Bloquea escrituras: detener la aplicación durante esta transacción y despliegue.
-- No normaliza montos ni modifica public.audit_log ni sus triggers.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';
LOCK TABLE public.gastos,public.pagos_saldo,public.plantilla_conceptos IN ACCESS EXCLUSIVE MODE;

-- CHECK de snapshots: mantiene números y strings históricos sin reescribir JSON.
CREATE FUNCTION public.var_casa_detalle_pesos(detalle jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE item jsonb; campo text; valor text;
BEGIN
 IF detalle IS NULL THEN RETURN true; END IF;
 IF jsonb_typeof(detalle)<>'array' THEN RETURN false; END IF;
 FOR item IN SELECT * FROM jsonb_array_elements(detalle) LOOP
  FOREACH campo IN ARRAY ARRAY['precio_unitario','subtotal'] LOOP
   valor := item->>campo;
   IF valor IS NULL OR valor !~ '^\d+(\.0+)?$' THEN RETURN false; END IF;
  END LOOP;
 END LOOP;
 RETURN true;
END $$;

DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM public.gastos WHERE monto IS NULL OR monto<=0 OR monto<>trunc(monto) OR monto::text IN ('NaN','Infinity','-Infinity')
   OR split_meman IS NULL OR split_paya IS NULL OR split_meman<0 OR split_paya<0
   OR split_meman+split_paya<>100 OR fecha IS NULL OR pagado_por IS NULL
   OR pagado_por NOT IN ('meman','paya','conjunto') OR NOT public.var_casa_detalle_pesos(detalle_plantilla))
 OR EXISTS (SELECT 1 FROM public.pagos_saldo WHERE monto IS NULL OR monto<=0 OR monto<>trunc(monto) OR monto::text IN ('NaN','Infinity','-Infinity'))
 OR EXISTS (SELECT 1 FROM public.plantilla_conceptos WHERE precio_unitario IS NULL OR precio_unitario<=0 OR precio_unitario<>trunc(precio_unitario) OR precio_unitario::text IN ('NaN','Infinity','-Infinity'))
 THEN RAISE EXCEPTION 'Datos incompatibles con pesos enteros. ROLLBACK y revisar diagnóstico/normalización manual aprobada.'; END IF;
END $$;

ALTER TABLE public.gastos ADD COLUMN responsabilidad_meman numeric, ADD COLUMN responsabilidad_paya numeric;
WITH resueltos AS (
 SELECT id,floor(monto*split_meman/100)+CASE
 WHEN mod(monto*split_meman,100)>50 THEN 1
 WHEN mod(monto*split_meman,100)=50 AND (pagado_por='meman' OR (pagado_por='conjunto' AND extract(day FROM fecha)::int%2=0)) THEN 1
 ELSE 0 END AS meman FROM public.gastos
)
UPDATE public.gastos g SET responsabilidad_meman=r.meman,responsabilidad_paya=g.monto-r.meman
FROM resueltos r WHERE g.id=r.id;

ALTER TABLE public.gastos
 ALTER COLUMN responsabilidad_meman SET NOT NULL, ALTER COLUMN responsabilidad_paya SET NOT NULL,
 ADD CONSTRAINT gastos_monto_pesos CHECK (monto IS NOT NULL AND monto>0 AND monto=trunc(monto) AND monto::text NOT IN ('NaN','Infinity','-Infinity')),
 ADD CONSTRAINT gastos_responsabilidades_pesos CHECK (
 responsabilidad_meman>=0 AND responsabilidad_paya>=0
 AND responsabilidad_meman=trunc(responsabilidad_meman) AND responsabilidad_paya=trunc(responsabilidad_paya)
 AND responsabilidad_meman+responsabilidad_paya=monto),
 ADD CONSTRAINT gastos_detalle_pesos CHECK (public.var_casa_detalle_pesos(detalle_plantilla));
ALTER TABLE public.pagos_saldo ADD CONSTRAINT pagos_saldo_monto_pesos CHECK (monto IS NOT NULL AND monto>0 AND monto=trunc(monto) AND monto::text NOT IN ('NaN','Infinity','-Infinity'));
ALTER TABLE public.plantilla_conceptos ADD CONSTRAINT plantilla_conceptos_precio_pesos CHECK (precio_unitario IS NOT NULL AND precio_unitario>0 AND precio_unitario=trunc(precio_unitario) AND precio_unitario::text NOT IN ('NaN','Infinity','-Infinity'));
COMMIT;
