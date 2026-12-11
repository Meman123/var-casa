# Var Casa

Gastos compartidos de Meman y Paula (`paya` en los datos). Aplicación full-stack
con Astro 7, TypeScript y PostgreSQL 16 mediante Cloudflare Hyperdrive y Workers
VPC. Interfaz mobile first, con temas claro y oscuro. No requiere un
servicio intermediario ni una base adicional. La versión 1.4 requiere una
migración manual del esquema existente, incluida en `sql/`.

## Arquitectura

- Astro **7.4.14**, adapter `@astrojs/cloudflare` **14.4.10**, `pg` **8.23.1**.
- SSR en **Cloudflare Workers**, con assets generados en `dist/client`.
- `src/lib/db.ts`: cliente PostgreSQL por petición, cierre en `finally`, límites
  de conexión y consulta. Hyperdrive mantiene el pool; no hay pools globales.
- `src/lib/services.ts`: SQL parametrizado, CRUD, filtros y consultas financieras.
  Páginas SSR y endpoints invocan estos mismos servicios, sin HTTP interno.
- `src/lib/finance.ts`: reglas financieras con `bigint` en pesos enteros.
- `src/lib/validation.ts`, `errors.ts`, `http.ts`: validación y errores públicos.
- `session.ts`, `security.ts`, `middleware.ts`: autenticación y protección de origen.
- CSS scoped, variables globales y TypeScript vanilla; gráficos de Chart.js
  empaquetados localmente. Sin frameworks adicionales de UI.

## PWA instalable (v1.5)

Var Casa puede instalarse desde `https://casa.yieldworks.com.co` en modo
`standalone`. El manifiesto usa ID, inicio y scope `/`. Los cuatro PNG de
`public/icons/` derivan del favicon existente; el maskable tiene fondo opaco y
el símbolo dentro del círculo seguro central. No hay banners de instalación.

- **iPhone/iPad:** abrir el sitio en Safari → Compartir → Agregar a Inicio
  (o Añadir a pantalla de inicio). Mantener «Abrir como app web» si aparece y
  confirmar. Abrir después desde su icono.
- **Android:** abrir el sitio en Chrome → menú ⋮ → Instalar aplicación
  (o Instalar y crear acceso directo → Instalar, según versión).
- Se conserva la cookie httpOnly de **30 días**. Al instalar, el sistema puede
  usar almacenamiento separado y solicitar iniciar sesión nuevamente.

`public/sw.js` se registra solo en producción. HTML/API requieren red con
`no-store`; no intercepta escrituras ni implementa colas o reenvíos. Guarda
exclusivamente pantalla offline y cuatro iconos, descargados sin cookies.
Los bundles de Astro conservan sus cabeceras HTTP existentes. La pantalla
estática muestra Reintentar ante un fallo de navegación GET; no necesita
recursos externos. Los datos siempre requieren internet. Ante una escritura
de resultado incierto, revisar Movimientos antes de volver a registrarla.

Los assets públicos del Worker sirven la PWA sin excepciones de autenticación.
`_headers` define MIME y revalidación; `/offline` es la URL canónica del archivo
`offline.html` en Cloudflare. Al modificar iconos/offline, incrementar
`CACHE_NAME` en `sw.js`; solo se limpian sus cachés obsoletas. Las actualizaciones
esperan al cierre de todas las ventanas de Var Casa, sin forzar recargas. El SO
puede tardar en refrescar iconos/metadatos. `theme-color` sigue el tema y las
safe areas protegen cabecera, contenido y controles fijos. Los diálogos siguen
siendo nativos. Sin cambios en PostgreSQL, Hyperdrive, n8n o Telegram.

Validación proporcional: `npm run test:pwa`, `npm run check`, `npm run build` y
`npm run test:pwa:browser` (Chrome, tras el build; datos simulados). Este último
comprueba caché, offline, ausencia de reenvíos, tema y safe areas simuladas por
variables CSS; guarda una captura en `.astro/pwa-review/`. Tras desplegar,
comprobar en dispositivos reales instalación standalone, login, tema,
notch/barra de gestos, offline/Reintentar y actualización al cerrar/reabrir.
La primera carga y la instalación requieren conexión. Sin dependencias nuevas.

Comprobación local v1.5: **16 pruebas específicas aprobadas**, Astro check sin
errores/advertencias/observaciones (85 archivos), build SSR y revisión Chrome
correctos. No se ejecutó de nuevo la batería financiera ni se desplegó.

## Experiencia de uso

La navegación principal tiene tres secciones:

| Ruta | Contenido |
| --- | --- |
| `/` | Saldo global, última transferencia reciente, gastos y responsabilidades del mes, movimientos |
| `/movimientos` | Gastos y transferencias agrupados por fecha, filtros y paginación |
| `/estadisticas` | Estado de cuenta mensual, responsabilidades, categorías y evolución de seis meses |
| `/configuracion` | Categorías y cierre de sesión, accesible desde el icono superior |

En móvil, navegación inferior persistente y acción de nuevo gasto. En los
formularios de gasto y transferencia, Guardar queda accesible sobre la barra
inferior. En escritorio, navegación superior y composición de dos columnas.
Las rutas antiguas `/historico` y `/historico/YYYY-MM` redirigen a Movimientos.

Identidad visual: superficies mate, tipografía Inter con respaldo del sistema,
verde para Meman y terracota para Paula. Temas claro y oscuro, indicadores de
foco, áreas táctiles de al menos 44 px y respeto por movimiento reducido.

El formulario de gasto empieza por el monto y ofrece repartos 50/50, 100%
Meman, 100% Paula o porcentajes personalizados precisos con complemento
automático. La vista previa reutiliza `resolverResponsabilidades`; al editar
sin cambios financieros muestra las responsabilidades persistidas.
Fecha actual en Bogotá y 50/50 por defecto; el último pagador seleccionado se
recuerda en `localStorage` cuando está disponible. Al elegir Ambos se explica
el desembolso 50/50. La fecha se puede cambiar sin ocupar el flujo principal.

Las transferencias precargan dirección y monto del saldo acumulado, y permiten
abonos parciales. Se puede intercambiar el origen y el destino con un botón.
Los movimientos enlazan directamente a su edición, donde están las acciones
de eliminación con confirmación. El filtro por tipo utiliza los servicios
existentes de gastos y transferencias, sin nuevos endpoints ni SQL.

La navegación usa el ClientRouter de Astro. Las mutaciones bloquean envíos
duplicados, muestran estados de guardado/errores y navegan a una vista SSR
recién consultada con un aviso de éxito. No hay retrasos de confirmación ni
recargas completas en esos flujos. Los destinos de retorno se validan.
Las gráficas son barras simples: categorías en HTML y evolución con Chart.js,
con valores textuales accesibles. Los ceros de meses sin gastos se derivan del
historial real. No se incluyen datos de demostración en la aplicación.

Las tablas de negocio son `categorias`, `gastos`, `pagos_saldo` y, desde 1.2,
`plantilla_conceptos`. La versión 1.1
añade lectura e inserción en la tabla de auditoría existente `public.audit_log`.
La migración 1.4 se prepara en `sql/` para ejecución manual; no se ejecuta
desde la aplicación. Las categorías se desactivan y
sus gastos históricos se conservan. Un gasto puede mantener su categoría
inactiva al editarse, pero no se puede asignar una inactiva a otro gasto.

## Versión 1.1: identidad y actividad

El login conserva un único campo de contraseña y su composición visual. El
servidor compara siempre contra ambos secretos individuales mediante HMAC y
verificación de Web Crypto: `MEMAN_PASSWORD` identifica a Meman y
`PAYA_PASSWORD` a Paula. Si faltan secretos o las contraseñas son iguales,
responde 503 y no emite una sesión. Una contraseña incorrecta responde 401.
Se conserva el binding `LOGIN_LIMITER`.

La cookie firmada pasa al formato `v2.persona.expiración.firma`. La identidad
forma parte del contenido firmado. Las sesiones anteriores sin identidad dejan
de ser válidas, aunque se conserve `SESSION_SECRET`: ambos deben iniciar sesión
de nuevo tras actualizar. No hay selector de usuario, roles nuevos ni cambios
en quién paga o cómo se reparten los gastos. Ambos usuarios tienen los mismos
permisos. Configuración muestra discretamente quién tiene la sesión activa.

`src/lib/audit.ts` centraliza todas las mutaciones auditadas:

1. Valida el contexto de operación proporcionado por el servidor e inicia
   `BEGIN` sobre el mismo cliente `pg` de la petición.
2. Para editar/eliminar, lee el registro completo con `SELECT … FOR UPDATE`.
3. Ejecuta la mutación. Los `UPDATE` usan `IS DISTINCT FROM` para evitar
   escrituras y eventos si los datos no cambian, sin alterar `updated_at`.
4. Lee el estado nuevo completo de PostgreSQL. Los snapshots usan
   `to_jsonb(registro)::text`; se insertan como JSONB sin reconstruirlos a partir
   del payload ni convertir sus importes en JavaScript.
5. Inserta el evento y confirma con `COMMIT`. Si falla cualquier paso,
   incluido el INSERT de auditoría, ejecuta `ROLLBACK`.

La desactivación de categorías es `update`, con ambos estados. Las eliminaciones
de gastos/transferencias guardan el estado anterior y el nuevo nulo. Los eventos
de creación guardan únicamente el estado nuevo realmente persistido. El `id` y
`created_at` del evento los genera PostgreSQL. No se generan eventos retroactivos.

Los endpoints construyen `{ actor, origen: 'web' }` desde la sesión validada en
el middleware. Campos `actor` u `origen` del cliente se ignoran. Los servicios
de lectura no necesitan contexto; una mutación sin contexto autenticado se
rechaza. El contexto explícito permite incorporar más adelante otro adaptador
de servidor con sus orígenes permitidos; actualmente solo está habilitado `web`.

El historial privado vive en `/actividad`, con un icono en el encabezado de
Inicio. No cambia la navegación inferior. Muestra autor, operación, entidad,
información del movimiento, origen y fecha/hora en Bogotá. Los estados anterior
y nuevo se consultan en un detalle desplegable. Permite filtrar y paginar. Es
estrictamente de lectura; no hay herramientas para modificar o vaciar eventos.
El trigger inmutable existente no se modifica.

## Versión 1.2: conceptos por categoría

Configuración permite crear, editar, ordenar, desactivar y reactivar conceptos
desde **Plantilla personalizada** dentro de cada categoría. Es opcional. Al
crear una categoría, abrir esa sección permite continuar directamente con sus
conceptos después de guardar la categoría, en la misma pantalla. Cada concepto
se guarda por separado y tiene su propio evento transaccional. No existe otra
entidad de plantilla, ni categorías, nombres o precios precargados.

Nuevo gasto muestra automáticamente los conceptos activos de la categoría.
Los contadores empiezan en cero; el total y la responsabilidad individual se
actualizan con aritmética exacta. La descripción se genera con las cantidades
y se puede editar libremente. **Introducir monto manualmente** conserva la
categoría y guarda `detalle_plantilla = NULL`. Cambiar de categoría descarta
cantidades previas; al editar un gasto calculado se pide confirmar ese cambio.
La lista de movimientos conserva su composición: el desglose se consulta al
abrir la edición del gasto y también dentro del detalle de su auditoría.

`templates.ts` valida conceptos y selecciones y calcula subtotales con `bigint`.
`services.ts` consulta los precios vigentes bajo bloqueo compartido dentro de
la transacción del gasto. Solo acepta identificadores y cantidades enteras
entre 0 y 10.000, sin duplicados, con hasta 100 conceptos por gasto. Excluye
ceros del detalle y exige total positivo hasta `9999999999` COP. Los precios,
subtotales y el total no se toman del cliente. Un gasto calculado sigue siendo
un único movimiento financiero; usa las mismas responsabilidades persistidas
y reglas de pesos enteros que un gasto manual.

Cada catálogo mostrado lleva una revisión HMAC firmada en el servidor usando
el `SESSION_SECRET` existente; no se envía ese secreto al navegador. Si cambia
el catálogo, `POST/PUT /api/gastos` responde **409** con
`{ error, codigo: "plantilla_actualizada", plantilla: { categoria_id, conceptos, revision } }`.
No se guarda ni se genera auditoría. La interfaz actualiza precios y total,
conserva las cantidades todavía disponibles y exige pulsar **Confirmar y
guardar**. No hay reenvío automático. Si desaparecen todos los conceptos, no
se convierte silenciosamente a manual: se debe elegir ese modo explícitamente.

Los gastos calculados guardan un snapshot autosuficiente en `detalle_plantilla`:
`[{ concepto_id, nombre, cantidad, precio_unitario, subtotal }]`. Los importes
nuevos se almacenan como strings decimales para conservar precisión; también
se leen snapshots históricos con importes JSON numéricos. No se modifica ningún
gasto anterior ni se crean eventos históricos.

La edición usa exclusivamente los nombres y precios del snapshot **persistido**,
aunque los conceptos actuales cambien o se desactiven. Sin cambios de cantidades,
conserva intactos el monto y el detalle. Al modificar cantidades, recalcula con
los precios históricos. La conversión manual explícita borra el detalle del
estado nuevo y conserva el anterior en auditoría. El servidor rechaza detalles
históricos o precios arbitrarios enviados por el cliente.

Las mutaciones de conceptos reutilizan `mutacionAuditada`, con entidad
`plantilla_concepto`, acciones `create/update`, actor de sesión y origen `web`.
Las desactivaciones y reactivaciones son `update`; no hay borrado físico.
Los cambios inexistentes no actualizan timestamps ni generan eventos. Actividad
permite filtrar estos conceptos y muestra sus precios, estados y categoría.

### Contratos de plantillas

| Endpoint | Métodos | Uso |
| --- | --- | --- |
| `/api/plantilla-conceptos` | GET, POST, PUT | Listar todos, crear y actualizar conceptos; GET admite `categoria_id` |
| `/api/plantillas` | GET | Proyección de categorías activas y conceptos activos con revisión; admite `categoria_id` |
| `/api/gastos` | POST, PUT | Admite modo calculado actual, histórico o manual explícito |
| `/api/actividad` | GET | Añade filtro `entidad=plantilla_concepto` |

Concepto: `{ categoria_id, nombre, precio_unitario, orden, activo }`; PUT añade
`id`. `orden` es entero entre 0 y 2147483647. Desactivar/reactivar se hace con
PUT y `activo: false/true`, conservando los demás campos. Un concepto conserva
siempre su categoría. No hay endpoint DELETE de conceptos.

El cuerpo habitual del gasto añade una de estas variantes:

```json
{ "plantilla": { "modo": "actual", "revision": "revision-devuelta-por-el-servidor", "conceptos": [{ "concepto_id": 123, "cantidad": 2 }] } }
```

```json
{ "plantilla": { "modo": "historico", "conceptos": [{ "concepto_id": 123, "cantidad": 3 }] } }
```

```json
{ "plantilla": null, "monto": "12000.00" }
```

`historico` solo se admite en PUT sobre un gasto calculado con la misma
categoría; los IDs deben existir en su detalle persistido. `actual` usa el
catálogo vigente de una categoría activa y permite sustituir explícitamente
un detalle anterior. `monto` no determina el total en los modos calculados.
Omitir `plantilla` conserva compatibilidad: un gasto manual sigue siendo manual;
en uno histórico conserva monto y detalle si no cambian categoría ni importe.
Cambiar estos últimos requiere un modo explícito. No enviar `detalle_plantilla`
como entrada: se recibe solamente como parte del gasto guardado.

No hay secretos ni bindings nuevos, ni migraciones. Se mantienen las sesiones
individuales existentes. El rol de Hyperdrive debe tener SELECT/INSERT/UPDATE
sobre `plantilla_conceptos` y acceso a su identity, además de los permisos
existentes sobre gastos y auditoría. Los permisos se revisan manualmente; esta
versión no ejecuta cambios de esquema ni permisos.

## Versión 1.3: notificaciones financieras

Después de confirmar una creación, modificación o eliminación de gasto o
transferencia, se programa una única petición POST al webhook de n8n. No se
notifican categorías, conceptos, consultas, autenticaciones ni cambios inexistentes.
n8n se usa únicamente para la entrega a Telegram; PostgreSQL, los servicios y
la lógica financiera siguen funcionando independientemente de ese webhook.

`audit.ts` obtiene el ID BIGINT como texto, la fecha UTC y ambos snapshots
directamente del `INSERT ... RETURNING` del evento real. Esa misma sentencia
resuelve los nombres de categoría, incluyendo la anterior si cambió. Al eliminar
usa el estado anterior. Los detalles históricos de plantilla se conservan.
La petición HTTP se programa **solo después de resolver COMMIT** y fuera del
bloque que ejecuta rollback. Una transacción fallida nunca inicia el envío.

El adaptador instalado expone el contexto en `locals.cfContext`, que se transmite
desde los endpoints a los servicios. `notifications.ts` registra el envío mediante
`cfContext.waitUntil`, con timeout de cinco segundos y sin esperar la respuesta
del webhook para responder al usuario. No utiliza `locals.runtime` ni añade
tablas, colas o reintentos. Referencia: [contexto de ejecución de Astro Cloudflare](https://docs.astro.build/en/guides/integrations-guide/cloudflare/#execution-context).

Los secretos `VAR_CASA_WEBHOOK_URL` y `VAR_CASA_WEBHOOK_SECRET` ya existen en el
Worker; no hay que recrearlos ni cambiar n8n. En local son opcionales y su ejemplo
está vacío. Se envían `Content-Type: application/json` y `X-Var-Casa-Secret` a una
URL HTTPS, sin seguir redirecciones. Ningún secreto se incluye en el payload.
Si faltan variables o contexto, se omite el envío y se registra una advertencia.
Los fallos de red, timeout y HTTP se capturan sin revertir la operación ni devolver
un error al usuario. Los logs no contienen URL, secreto, respuesta ni snapshots.

El payload contiene `event_id`, `actor`, `accion`, `entidad`, `entidad_id`, `origen`,
`datos_anteriores`, `datos_nuevos`, `contexto` y `created_at`. El actor proviene del
evento auditado y es independiente del pagador. Las transferencias conservan
`de_quien`, `a_quien` y sus demás campos existentes.

La entrega es de mejor esfuerzo: no hay reintentos ni recuperación de eventos
perdidos por fallos del webhook o una interrupción del Worker tras el COMMIT.
El ID del evento permite identificarlo en el receptor, pero no se añade una
garantía de entrega. La auditoría permanece persistida independientemente del envío.

Configuración destaca **Guardar concepto** con el botón primario existente y
una aclaración de su alcance. No cambia su lógica ni la de Guardar cambios de la categoría.

Validación proporcional de 1.3, sin la batería completa ni pruebas visuales:

```powershell
node --experimental-transform-types --test tests/notifications.test.ts tests/audit.test.ts
npm.cmd run check
npm.cmd run build
```

Las pruebas específicas usan un cliente pg y fetch simulados, sin acceso al
webhook ni a PostgreSQL real. La comprobación funcional en producción es manual;
Windows sigue bloqueando workerd y no se intenta resolver esa limitación.
No se ha desplegado desde esta sesión. Para publicar cuando se decida:

```powershell
npm.cmd run deploy
```

Archivos de 1.3: nuevo `src/lib/notifications.ts` y `tests/notifications.test.ts`;
actualizados `src/lib/{audit,services,db,http}.ts`, `src/env.d.ts`,
`src/components/EditorConceptos.astro`, `tests/helpers/audit-client.ts`,
`tests/ui-browser.mjs` (adaptación del inyector de fixtures, sin ejecutar pruebas
visuales), `.dev.vars.example` y este README. No cambia el esquema, los cálculos financieros,
las credenciales remotas ni los workflows externos.

## Finanzas y periodos

Un pagador individual desembolsa todo el gasto; `conjunto` desembolsa 50/50.
La responsabilidad depende únicamente de los porcentajes. Se calcula así:

```text
saldo Meman = desembolso Meman − responsabilidad Meman
            + transferido de Meman a Paula − transferido de Paula a Meman
```

Positivo: Paula debe a Meman. Negativo: Meman debe a Paula. Cero: están a mano.
Las transferencias pueden ser parciales, liquidar o invertir el saldo. Nunca
incrementan gastos ni cambian las responsabilidades mensuales.

Los importes son **pesos enteros**. API y webhook conservan strings decimales
con `.00` por compatibilidad. Se aceptan `"1000"`, `"1000.00"` o un número JSON
entero; se rechazan fracciones. Máximo por gasto/transferencia/precio/total de
plantilla: `9999999999` COP. Los cálculos usan `bigint` y SQL conserva `NUMERIC`.
Los porcentajes conservan dos decimales y complemento exacto. Solo la
presentación de porcentajes y gráficos utiliza `Number`.

Se usa **resto mayor por gasto en pesos**: cada parte recibe su piso, y el peso
restante corresponde al residuo mayor. Si los residuos empatan, favorece al
pagador; para conjunto, Meman en día par y Paula en día impar. Aplica también a
porcentajes distintos de 50/50. Desembolso conjunto deriva siempre de 50/50 con
la misma regla, de modo que conjunto 50/50 no crea deuda por redondeo.

`gastos.responsabilidad_meman` y `responsabilidad_paya` son la fuente de verdad.
Solo el backend las resuelve al crear o cambiar monto, fecha, pagador o reparto.
Cambiar descripción, categoría o detalle sin afectar esos campos conserva sus
valores. No se recalculan en lecturas ni a partir de precios actuales. Las
restricciones exigen partes no negativas, enteras y cuya suma sea el monto.
Las consultas agrupan por las responsabilidades persistidas y fecha para
conservar el desembolso determinista por operación.

El saldo es global, incluyendo todos los gastos y transferencias, aunque se
consulte otro mes. Los resúmenes usan exclusivamente la fecha del gasto. Los
meses son filtros `YYYY-MM`; no se crean, abren ni cierran. Se pueden modificar
movimientos de cualquier fecha. Fechas predeterminadas y mes actual usan
`America/Bogota`; la presentación usa COP sin decimales y miles colombianos.

## Versión 1.4: preparación y actualización manual

El gasto pertenece a un mes; la deuda pertenece a la pareja. Inicio presenta
responsabilidades acumuladas del mes, sus porcentajes reales y una barra con
los colores habituales. La última transferencia es global: se ordena por fecha
efectiva e ID, excluye futuras y aparece solo en quince fechas calendario
(hoy y los catorce días anteriores en Bogotá), incluso con saldo cero.

Estadísticas calcula en una sola sentencia el estado inicial, los gastos y
transferencias del mes y el saldo final. El saldo inicial incluye todo lo
anterior al primer día. El final histórico incluye el último día completo;
para el mes actual se denomina «Saldo actual» y excluye fechas posteriores a
hoy. Los totales de gastos y transferencias siguen abarcando el mes completo,
tal como aclara la interfaz, aunque existan registros futuros. El saldo global
conserva su alcance de todos los registros, independiente del selector mensual.
Los meses vacíos arrastran deuda. No hay cierres ni snapshots mensuales; editar
o eliminar un movimiento retroactivo afecta automáticamente los períodos.

### SQL entregado y condición pendiente

- [`sql/v1.4-diagnostico.sql`](sql/v1.4-diagnostico.sql): consultas solo lectura,
  bajo una instantánea repetible. Devuelve columnas/restricciones/triggers
  reales, filas fraccionarias y cantidades afectadas de gastos, transferencias,
  conceptos y detalles JSON, saldo global actual, propuesta y variación.
- [`sql/v1.4-migracion.sql`](sql/v1.4-migracion.sql): transacción con bloqueo y
  tiempos máximos; conserva los tipos NUMERIC existentes, agrega únicamente las
  dos responsabilidades, las completa por resto mayor y activa restricciones.
  Incluye una función inmutable de validación del dinero de snapshots JSON.
  No reescribe detalles ni auditorías, no cambia triggers, montos o porcentajes
  históricos, ni ejecuta nada desde la aplicación. No es reejecutable.

**Pendiente del propietario:** no se consultó PostgreSQL real ni se ejecutó
la migración. Las pruebas locales usan un cliente `pg` simulado; no sustituyen
la revisión y prueba de SQL sobre una copia de respaldo bajo control del
propietario. Revisar el diagnóstico de tipos, constraints y triggers antes de
ejecutar: se asumen los nombres y columnas del repositorio y PostgreSQL 16.

Si hay fracciones, la migración aborta con una excepción y debe ejecutarse
`ROLLBACK;`. La propuesta de normalización es **half-up al peso más cercano**
para gastos, transferencias y precios; no se aplica automáticamente. Para un
snapshot, se propone redondear su precio histórico y multiplicar por la
cantidad; el diagnóstico muestra el nuevo total y la variación respecto al
gasto. Esta alternativa puede diferir de redondear directamente el total:
resolver cada discrepancia explícitamente antes de preparar SQL de
normalización. Los resultados cero y los detalles inválidos requieren
decisión individual. Guardar una lista revisada por ID con valor anterior,
valor propuesto y motivo; aprobarla manualmente. Nunca modificar movimientos
para forzar un saldo ni reescribir el historial de auditoría.

El saldo proyectado compara el algoritmo anterior (half-up en centavos,
conjunto favorece a Meman) con el nuevo, usando montos normalizados propuestos.
Es una estimación pendiente si hay fracciones; si todos los montos son enteros,
es el impacto exacto del backfill. No incluye automáticamente una decisión de
recalcular totales desde snapshots normalizados. No puede informarse una
variación real sin los resultados del diagnóstico.

### Orden operativo en pgAdmin y Cloudflare

1. Guardar un backup verificable y la versión anterior del Worker. En pgAdmin,
   abrir la base existente y ejecutar todo `sql/v1.4-diagnostico.sql`; guardar
   los resultados. No modificar Hyperdrive, secretos ni n8n.
2. Revisar fracciones, incompatibilidades y variación de saldo. Si existen,
   aprobar y aplicar una normalización por ID por separado; volver a ejecutar
   el diagnóstico. Esta tarea no incluye esa ejecución ni una aprobación tácita.
3. Probar el archivo de migración sobre una copia restaurada del backup bajo
   control del propietario y comprobar permisos del rol de la app sobre la
   función de validación (EXECUTE) y los campos nuevos (SELECT/INSERT/UPDATE).
   Con permisos a nivel de tabla no hacen falta grants de columnas.
4. En la actualización real, suspender el acceso/escrituras a Var Casa y evitar
   instancias antiguas concurrentes. Ejecutar **todo**
   `sql/v1.4-migracion.sql` en pgAdmin. Si falla, `ROLLBACK;`, resolver la causa
   y no desplegar. Las fracciones o los datos incompatibles nunca se corrigen
   dentro de esta migración. No deshabilitar triggers de auditoría.
5. Verificar integridad y saldo con las consultas siguientes. Desplegar el
   build revisado mediante `npx wrangler deploy` desde este repositorio (Worker,
   no Pages). Ejecutar `npm run build` antes solo si cambió el código desde la
   validación final; `npm run deploy` reconstruye y también es válido. No
   publicar código v1.4 antes de la migración ni volver a ejecutar el Worker
   anterior después: no sabe escribir las columnas NOT NULL nuevas.
6. Reabrir el acceso y realizar las comprobaciones manuales. Si es necesario
   revertir, mantener acceso suspendido y restaurar de forma coordinada base y
   Worker desde el respaldo; no eliminar columnas ni ajustar saldos a mano.

```sql
SELECT count(*) AS gastos_invalidos FROM public.gastos
WHERE responsabilidad_meman IS NULL OR responsabilidad_paya IS NULL
 OR responsabilidad_meman < 0 OR responsabilidad_paya < 0
 OR responsabilidad_meman <> trunc(responsabilidad_meman)
 OR responsabilidad_paya <> trunc(responsabilidad_paya)
 OR responsabilidad_meman + responsabilidad_paya <> monto;

WITH gastos_resueltos AS (
 SELECT CASE pagado_por WHEN 'meman' THEN monto WHEN 'paya' THEN 0
 ELSE floor(monto/2) + CASE WHEN mod(monto,2)=1
 AND extract(day FROM fecha)::int%2=0 THEN 1 ELSE 0 END END
 - responsabilidad_meman AS diferencia FROM public.gastos
)
SELECT coalesce(sum(diferencia),0) +
 (SELECT coalesce(sum(CASE de_quien WHEN 'meman' THEN monto ELSE -monto END),0)
 FROM public.pagos_saldo) AS saldo_global_meman FROM gastos_resueltos;
-- Positivo: Paula le debe a Meman; negativo: Meman le debe a Paula.
```

### Compatibilidad y comprobaciones

No cambian autenticación, sesión, permisos, categorías, contratos de plantillas,
revisión HMAC, transacciones auditadas ni transporte de Telegram. Las
responsabilidades aparecen como campos adicionales en snapshots de nuevos
eventos; los eventos antiguos permanecen intactos. La UI redondea al peso la
presentación de importes fraccionarios de auditorías antiguas, sin modificar el
JSON guardado. El esquema y tipos superiores del webhook permanecen iguales.
Si el workflow de n8n fija dos decimales, ajustar allí el formato es una tarea
independiente: usar COP/es-CO con ambos límites de fracción en cero. No se ha
modificado n8n ni su configuración.

Comprobar manualmente después de migrar y desplegar:

- Iniciar sesión con cada identidad; ambos ven la misma deuda y dirección.
- Crear $100.001 al 33/67 y gastos conjuntos impares 50/50 en días par/impar;
  revisar montos enteros y ausencia de deuda artificial.
- Editar solo descripción y comprobar que las responsabilidades no cambian;
  cambiar monto/fecha/reparto y comprobar que se recalculan.
- Registrar abono, liquidación y sobrepago, revisar ambas direcciones y la
  última transferencia reciente (también con saldo cero).
- Cambiar de mes, revisar saldo inicial/final, mes vacío y edición retroactiva;
  en el mes actual comprobar que el saldo ignora fechas futuras.
- Crear/editar gasto de plantilla tras cambiar su precio vigente; confirmar
  precios históricos, conflicto 409, evento de auditoría y Telegram.
- Revisar Inicio y Estadísticas en móvil/escritorio y ambos temas.

Archivos nuevos: `sql/v1.4-{diagnostico,migracion}.sql`,
`src/components/EstadoCuenta.astro`, `tests/financial-v14.test.ts`.
Modificados: `src/lib/{finance,format,validation,types,services,templates,activity,expense-template}.ts`,
`src/components/{BalanceCard,ResumenMes,PanelMes,DistribucionCategorias,FormularioGasto,FormularioTransferencia,EditorConceptos,MovimientoFila}.astro`,
`src/pages/estadisticas/index.astro`, pruebas financieras/servicios/plantillas/UI,
`tests/helpers/audit-client.ts`, `README.md` y convenciones de agentes.
Sin dependencias nuevas. La implementación queda para revisión y despliegue
manual; no se realiza commit, push, migración ni despliegue desde esta tarea.

Validación local de v1.4:

- `npm test`: 112 pruebas aprobadas; incluye restos mayores, empates fuera de
  50/50, conjuntos, rechazo de fracciones, persistencia, ediciones no
  financieras, continuidad mensual, retroactividad, transferencias en ambos
  sentidos, sobrepagos y ventana de quince fechas.
- `npm run check`: 81 archivos, cero errores, advertencias y observaciones;
  incluye comprobación de TypeScript y componentes Astro.
- `npm run build`: build SSR de Cloudflare correcto.
- `npm run test:ui`: revisión Chrome con datos simulados correcta en móvil y
  escritorio, temas, formularios, HMAC/409, conceptos y actividad. Capturas en
  `.astro/ui-review/`; logs de validación en `.astro/v14-*.log`.
- La migración SQL no se ejecutó; su comprobación sobre los datos y esquema
  reales permanece a cargo del propietario antes de actualizar.

## Configuración de Cloudflare

`wrangler.jsonc` configura:

| Configuración | Valor |
| --- | --- |
| Worker | `var-casa` |
| Compatibility date | `2026-04-15` |
| Compatibility flag | `nodejs_compat` |
| Hyperdrive binding | `HYPERDRIVE` |
| Hyperdrive ID | `3a8c8adc1c8443dda0eb718c3a10306f` |
| Desarrollo | binding Hyperdrive remoto (`remote: true`) |
| Rate limiter | `LOGIN_LIMITER`, 5 intentos / 60 s por IP y ubicación Cloudflare |
| Namespace del rate limiter | `734831` (reservar este número en la cuenta para esta app) |

La configuración existente de Hyperdrive debe seguir apuntando a **varcasa**
mediante la conexión privada Workers VPC y conservar **la caché desactivada**.
El binding no duplica ni reconfigura esa conexión. No hace falta un binding
VPC adicional en esta aplicación si Hyperdrive ya tiene configurada su ruta
privada. Las credenciales permanecen en Hyperdrive. No se configura
`DATABASE_URL` ni ninguna URL de PostgreSQL en el frontend o en Git.

El adapter genera el entrypoint, el binding de assets y
`dist/server/wrangler.json`. Wrangler descubre este resultado a través de
`.wrangler/deploy/config.json`. No usar `wrangler pages deploy`: esta versión
se despliega como **Worker**, no como proyecto Pages. Si antes se utilizaba
Pages, el dominio se asociará al Worker cuando se realice el cambio a producción.

La autenticación usa exclusivamente la cookie HMAC existente. Se configura un
driver de memoria sin uso para las sesiones nativas de Astro, evitando el KV
que el adapter aprovisionaría automáticamente; no se guardan sesiones allí.

Referencias de compatibilidad:
[adapter de Astro](https://docs.astro.build/en/guides/integrations-guide/cloudflare/),
[pg con Hyperdrive](https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/postgres-drivers-and-libraries/node-postgres/),
[Hyperdrive remoto en desarrollo](https://developers.cloudflare.com/hyperdrive/configuration/local-development/).

## Secretos manuales

| Secreto | Uso |
| --- | --- |
| `MEMAN_PASSWORD` | Contraseña larga y única de Meman |
| `PAYA_PASSWORD` | Otra contraseña larga y única de Paula; debe ser diferente |
| `SESSION_SECRET` | Secreto aleatorio de al menos 32 caracteres para HMAC |

En local, crear `.dev.vars` a partir de `.dev.vars.example` y sustituir los
marcadores. No versionar el archivo. En producción, configurar los tres como
**Secrets** del Worker `var-casa`. Generar el secreto, por ejemplo, con:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Cookies: httpOnly, SameSite=Lax, Secure en producción y en HTTPS, duración de
30 días. Logout elimina la cookie. Cambiar `SESSION_SECRET` invalida todas las
sesiones; cambiar solo una contraseña individual no revoca cookies existentes.
Conservar el `SESSION_SECRET` actual al actualizar a 1.1. `APP_PASSWORD` ya no
se lee en el código, pero debe permanecer en Cloudflare hasta validar el nuevo
despliegue; su eliminación posterior es manual.

Todas las páginas salvo `/login` y todos los endpoints salvo `/api/login`
requieren sesión. Una API privada sin sesión responde 401 JSON; una página
redirige al login. Toda solicitud de modificación exige `Origin` igual al
origen de la aplicación, incluido login y logout. Los clientes externos deben
enviar explícitamente ese header y una cookie válida. Los datos privados se
responden con `Cache-Control: private, no-store`.

El rate limiter usa un binding de Cloudflare compartido entre instancias, con
límites aproximados por ubicación; no pretende ser un límite global estricto.
Si faltan secretos o el limiter, el login falla cerrado con 503.

## Ejecutar

Usar Node **24 LTS** (mínimo declarado: 22.12). En PowerShell, si la política
impide ejecutar `npm.ps1`/`npx.ps1`, usar `npm.cmd` y `npx.cmd`.

```sh
npm ci
```

PowerShell, para preparar secretos locales:

```powershell
Copy-Item .dev.vars.example .dev.vars
notepad .dev.vars
```

Autenticarse en la cuenta Cloudflare que contiene el Hyperdrive existente y
arrancar en segundo plano:

```sh
npx wrangler login
npm run dev -- --background
npm run dev:status
npm run dev:logs
```

Abrir la URL que informa Astro (habitualmente `http://localhost:4321`). Terminar:

```sh
npm run dev:stop
```

El desarrollo accede al **mismo PostgreSQL existente**, mediante el binding
remoto; guardar/eliminar en la UI modifica esos datos. No se crea una base de
desarrollo ni se requiere exponer PostgreSQL en Internet. El inicio requiere
Cloudflare autenticado y que Windows permita ejecutar `workerd.exe`.

## Endpoints

| Ruta | Métodos | Función |
| --- | --- | --- |
| `/api/login` | POST | `{ "password": "..." }`, emite cookie |
| `/api/logout` | POST | Elimina cookie y redirige al login |
| `/api/gastos` | GET, POST, PUT, DELETE | Listar/consultar, crear, editar, eliminar |
| `/api/categorias` | GET, POST, PUT, DELETE | Listar, crear, editar, desactivar |
| `/api/pagos-saldo` | GET, POST, PUT, DELETE | Transferencias: listar/consultar, crear, editar, eliminar |
| `/api/movimientos` | GET | Gastos y transferencias en una lista paginada |
| `/api/resumen?mes=YYYY-MM` | GET | Gastos, desembolsos y responsabilidades del mes |
| `/api/saldo` | GET | Saldo y componentes acumulados de todos los meses |
| `/api/distribucion?mes=YYYY-MM` | GET | Suma mensual de gastos por categoría |
| `/api/evolucion` | GET | Totales por mes con gastos, en orden descendente |
| `/api/actividad` | GET | Historial de auditoría privado, de solo lectura |

`GET /api/actividad` acepta `actor=meman|paya`,
`accion=create|update|delete`, `entidad=gasto|transferencia|categoria|plantilla_concepto`,
`limite` (1–100, por defecto 25) y `offset` (por defecto 0). Los filtros
vacíos se omiten. Responde `{ eventos, limite, offset, hay_mas }`, con un orden
estable por `created_at DESC, id DESC`. El ID BIGINT se devuelve como string.
Los estados contienen todos los campos de la fila persistida, incluidos nulos
y timestamps. El endpoint no permite POST, PUT ni DELETE.

`resumen` y `distribucion` omiten `mes` para consultar el actual de Bogotá.
`saldo` ignora filtros mensuales. `evolucion` no incluye transferencias.

GET de gastos y transferencias acepta `id` para devolver un objeto, o filtros
para devolver un array. DELETE usa `?id=123`; PUT usa el objeto completo con
`id`. DELETE de categorías **solo desactiva**. GET categorías incluye inactivas;
`?activas=true` devuelve solo activas. PUT puede reactivarlas con `activa: true`.

Filtros de listas: `mes`, `desde` y `hasta` inclusivos (`YYYY-MM-DD`),
`categoria_id`, `pagado_por` (`meman`, `paya`, `conjunto`), `limite` (1–200,
predeterminado 100) y `offset` (predeterminado 0). Si se combina un mes con
fechas, se usa la intersección. No enviar parámetros vacíos. Para transferencias,
pagador filtra `de_quien`; un filtro por categoría o `conjunto` las excluye.
La UI pagina 50 movimientos. Los filtros de movimientos no cambian el resumen
del mes ni el saldo global.

Ejemplos de cuerpos JSON:

```json
{
  "categoria_id": 1,
  "descripcion": "Mercado semanal",
  "monto": "120000.50",
  "fecha": "2026-12-09",
  "pagado_por": "meman",
  "split_meman": "50.00",
  "split_paya": "50.00"
}
```

```json
{
  "de_quien": "paya",
  "a_quien": "meman",
  "monto": "30000.00",
  "fecha": "2026-12-09",
  "descripcion": "Abono"
}
```

```json
{ "nombre": "Salud", "icono": "heart", "color": "#0f9d71", "activa": true }
```

Fecha omitida: hoy en Bogotá. División omitida: 50/50; si se envía únicamente
`split_meman`, Paula recibe el complemento. Los porcentajes deben sumar 100.
Categorías aceptan `icono` y `color` nulos; la UI usa valores de respaldo.

Respuestas: 201 al crear; 200 al consultar/editar/eliminar; errores JSON
`{ "error": "mensaje" }` con 400 (validación), 401 (sesión/contraseña),
403 (origen), 404 (registro), 409 (nombre duplicado), 413 (cuerpo >16 KiB),
415 (Content-Type), 429 (login, con Retry-After) o 503 (configuración/servicio).
Los endpoints JSON de escritura exigen `Content-Type: application/json`.

## Verificar y desplegar

```sh
npm test
npm run check
npm run build
```

Las pruebas cubren los nueve escenarios financieros solicitados, redondeo,
sumas grandes, validación, fechas de Bogotá, firmas y expiración de cookies,
orígenes y servicios con cliente simulado. No crean bases ni escriben en la
base existente. El build no conecta a PostgreSQL.

Comprobación de UI opcional con Chrome instalado, después del build:

```sh
npm run test:ui
```

`tests/ui-browser.mjs` renderiza el build real con el contenedor de Astro y
servicios **simulados únicamente dentro de esa prueba**. No ejecuta workerd,
no abre PostgreSQL ni utiliza credenciales. Comprueba diez vistas en anchos
390 y 1440 en las pantallas afectadas por v1.4, formularios, filtros,
confirmaciones, errores y estados
vacíos. Genera capturas en `.astro/ui-review/` (ignorado por Git). Usa Chrome
en la ruta habitual de Windows; `CHROME_PATH` permite indicar otro ejecutable.
Esta comprobación no sustituye una integración con Cloudflare y el VPS.

El procedimiento siguiente documenta la actualización anterior, v1.2.
**Para v1.4 seguir el orden de migración y despliegue manual indicado arriba.**
La versión 1.1 ya funcionaba en
`https://casa.yieldworks.com.co`. Cuando decidas actualizar, desde la raíz del
repositorio y la cuenta Cloudflare correspondiente:

```sh
npx wrangler login
npm test
npm run check
npm run build
npm run test:ui
npx wrangler deploy --dry-run
npm run deploy
```

`deploy` vuelve a construir y ejecuta `wrangler deploy`, usando el Worker y
los bindings de la configuración generada. Configurar los secretos para el
mismo Worker y cuenta. En PowerShell se puede usar `npm.cmd` y `npx.cmd`.
No cambiar el dominio, Hyperdrive ni el `SESSION_SECRET` existente. Si este
último no existiera, configurarlo con `npx wrangler secret put SESSION_SECRET`.
En la actualización 1.2 no se requerían migraciones. La base ya contiene
`plantilla_conceptos`, `gastos.detalle_plantilla` y la entidad de auditoría
`plantilla_concepto`. No hay secretos nuevos que configurar para 1.2.

El rol PostgreSQL de Hyperdrive debe tener SELECT e INSERT sobre la tabla
`public.audit_log` existente y permiso para su identity, además de los permisos
de negocio actuales. Si faltan permisos de auditoría, una mutación fallará y se
revertirá; no continuará sin auditar. Verificar esos permisos manualmente antes
de la actualización, sin otorgar UPDATE/DELETE/TRUNCATE al historial.

Después de desplegar, crear los conceptos deseados manualmente desde
Configuración y comprobar un gasto calculado, uno manual y la edición histórica
tras modificar un precio. Verificar los eventos de conceptos y gastos en
Actividad. Confirmar que el saldo, resúmenes y login de ambos se conservan.
Esta sesión
no configura secretos remotos ni publica el Worker.

## Archivos de la versión 1.2

Creado: `src/lib/{templates,template-revision,expense-template}.ts`,
`src/components/{CamposPlantilla,EditorConceptos}.astro`,
`src/pages/api/{plantilla-conceptos,plantillas}.ts` y `tests/templates.test.ts`.

Modificado: `src/lib/{types,validation,services,audit,activity,db,errors,http,client}.ts`,
`src/components/{FormularioGasto,FormularioCategoria,EventoActividad}.astro`,
`src/pages/{configuracion,actividad}/index.astro`, ambas páginas del formulario
de gastos, `tests/{access.test.ts,ui-browser.mjs,helpers/audit-client.ts}`,
`README.md`, `AGENTS.md` y `CLAUDE.md`. Sin dependencias nuevas.

## Archivos de la versión 1.1

Creado: `src/lib/{auth,audit,activity}.ts`,
`src/components/EventoActividad.astro`, `src/pages/actividad/index.astro`,
`src/pages/api/actividad.ts`, `tests/{auth,audit,access,activity}.test.ts` y
`tests/helpers/audit-client.ts`.

Modificado: `.dev.vars.example`, `README.md`, `AGENTS.md`, `CLAUDE.md`,
`src/env.d.ts`, `src/middleware.ts`,
`src/lib/{db,http,services,session,types,validation}.ts`,
`src/pages/api/login.ts`, `src/pages/login.astro`,
`src/pages/configuracion/index.astro`, `src/layouts/BaseLayout.astro`,
`src/components/Icono.astro`, `tests/{security,services}.test.ts` y
`tests/ui-browser.mjs`. No cambia `finance.ts`, las consultas financieras,
los formularios de gastos/transferencias, sus contratos ni los estilos globales.

## Archivos de la migración

Creado:

- `wrangler.jsonc`, `.dev.vars.example`.
- `src/lib/{db,services,finance,validation,errors,http,security}.ts`.
- `src/components/{PanelMes,ResumenMes,FormularioCategoria,FormularioTransferencia}.astro`.
- `src/pages/api/{movimientos,resumen,saldo,distribucion,evolucion}.ts`.
- `src/pages/transferencias/nueva.astro`, `src/pages/transferencias/[id]/editar.astro`.
- `tests/{finance,validation,security,services}.test.ts`.

El rediseño añade `src/lib/{ui,client}.ts`, componentes `Icono`, `SelectorMes`,
`MovimientoFila` y `DistribucionCategorias`, las páginas `movimientos/index`
y `estadisticas/index`, `tests/ui.test.ts` y `tests/ui-browser.mjs`. Actualiza
el layout, estilos globales, favicon, Inicio, login y todos los formularios.

Modificado:

- `package.json`, `package-lock.json`, `astro.config.mjs`, `.gitignore`.
- `README.md`, `AGENTS.md`, `CLAUDE.md`.
- `src/env.d.ts`, `src/middleware.ts`, `src/lib/{types,format,session}.ts`.
- `src/components/{BalanceCard,GastoCard,FormularioGasto}.astro`.
- `src/pages/index.astro`, ambas páginas de `historico`, páginas de crear y
  editar gastos, `configuracion/index.astro`.
- `src/pages/api/{gastos,categorias,pagos-saldo,login,logout}.ts`.

Retirado: cliente de webhooks, utilidades de rachas, componentes de presupuestos,
rachas y estados de meses, endpoint de cierre y antiguo `.env.example`.
Los archivos Repomix del usuario se han conservado tal como estaban al comenzar.

## Estado de validación y pendientes

- 88 pruebas pasan, conservando las 63 anteriores. `astro check`: 0 errores,
  warnings o hints.
- Build SSR de Cloudflare completado. Auditoría tras actualizar dependencias
  compatibles: 0 vulnerabilidades reportadas.
- `wrangler deploy --dry-run` completado: paquete válido y bindings
  `HYPERDRIVE`, `LOGIN_LIMITER` y `ASSETS` reconocidos. Sin publicación.
- Comprobación de UI con fixtures locales y Chrome: 48 combinaciones de
  pantalla/ancho sin desbordamientos, además de pruebas de interacción.
- No quedan dependencias funcionales del intermediario anterior ni referencias
  a las estructuras SQL retiradas en `src/`.
- **Pendiente de integración real de 1.2**: Windows bloquea `workerd.exe`
  por Control de aplicaciones. No se ha intentado solucionar otra vez ese
  bloqueo. Las pruebas usan Web Crypto real, middleware/endpoints con bindings
  simulados y un cliente pg simulado con rollback; no validan ejecución de SQL,
  permisos ni bloqueos concurrentes contra el VPS real. La comprobación de
  navegador usa únicamente fixtures de prueba, sin acceso a producción.
- Para terminar esa comprobación, usar un entorno que permita ejecutar el
  runtime de Cloudflare, conservar los secretos individuales, autenticar Wrangler y
  arrancar con los comandos anteriores. No hay migraciones que ejecutar.
