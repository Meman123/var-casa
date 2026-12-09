# Var Casa

Gastos compartidos de Meman y Paula (`paya` en los datos). Aplicación full-stack
con Astro 7, TypeScript y PostgreSQL 16 mediante Cloudflare Hyperdrive y Workers
VPC. Interfaz mobile first, con temas claro y oscuro. No requiere un
servicio intermediario, una base adicional ni migraciones.

## Arquitectura

- Astro **7.4.14**, adapter `@astrojs/cloudflare` **14.4.10**, `pg` **8.23.1**.
- SSR en **Cloudflare Workers**, con assets generados en `dist/client`.
- `src/lib/db.ts`: cliente PostgreSQL por petición, cierre en `finally`, límites
  de conexión y consulta. Hyperdrive mantiene el pool; no hay pools globales.
- `src/lib/services.ts`: SQL parametrizado, CRUD, filtros y consultas financieras.
  Páginas SSR y endpoints invocan estos mismos servicios, sin HTTP interno.
- `src/lib/finance.ts`: reglas financieras con enteros `bigint` en céntimos.
- `src/lib/validation.ts`, `errors.ts`, `http.ts`: validación y errores públicos.
- `session.ts`, `security.ts`, `middleware.ts`: autenticación y protección de origen.
- CSS scoped, variables globales y TypeScript vanilla; gráficos de Chart.js
  empaquetados localmente. Sin frameworks adicionales de UI.

## Experiencia de uso

La navegación principal tiene tres secciones:

| Ruta | Contenido |
| --- | --- |
| `/` | Saldo global, transferencia, gastos y desembolsos del mes, últimos movimientos |
| `/movimientos` | Gastos y transferencias agrupados por fecha, filtros y paginación |
| `/estadisticas` | Desembolsos, responsabilidades, categorías y evolución de seis meses |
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
automático. La vista previa reutiliza `calcularTotales` sin cambiar sus reglas.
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

Solo se consultan/modifican `categorias`, `gastos` y `pagos_saldo`. No hay SQL de
creación, alteración ni migración del esquema. Las categorías se desactivan y
sus gastos históricos se conservan. Un gasto puede mantener su categoría
inactiva al editarse, pero no se puede asignar una inactiva a otro gasto.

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

Todos los importes API son **strings decimales con dos decimales**. Se aceptan
strings o números JSON con hasta dos decimales en las entradas; se recomiendan
strings. Máximo por gasto/transferencia: `9999999999.99` COP. Los cálculos usan
`bigint`, y los totales SQL conservan `NUMERIC`; no se convierten a floats. Solo
los gráficos convierten importes a números para dibujarlos.

Política de redondeo: **half-up por gasto a dos decimales**, calculando primero
la responsabilidad de Meman y asignando el complemento a Paula. Si un pago
conjunto tiene un céntimo indivisible, se asigna a Meman y el complemento a
Paula. Así las partes siempre suman el monto original. Agrupar gastos idénticos
en SQL y multiplicar después conserva este redondeo por operación.

El saldo es global, incluyendo todos los gastos y transferencias, aunque se
consulte otro mes. Los resúmenes usan exclusivamente la fecha del gasto. Los
meses son filtros `YYYY-MM`; no se crean, abren ni cierran. Se pueden modificar
movimientos de cualquier fecha. Fechas predeterminadas y mes actual usan
`America/Bogota`; la presentación usa COP con céntimos.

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
| `APP_PASSWORD` | Contraseña compartida larga y única |
| `SESSION_SECRET` | Secreto aleatorio de al menos 32 caracteres para HMAC |

En local, crear `.dev.vars` a partir de `.dev.vars.example` y sustituir los
marcadores. No versionar el archivo. En producción, configurar ambos como
**Secrets** del Worker `var-casa`. Generar el secreto, por ejemplo, con:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Cookies: httpOnly, SameSite=Lax, Secure en producción y en HTTPS, duración de
30 días. Logout elimina la cookie. Cambiar `SESSION_SECRET` invalida todas las
sesiones; cambiar solo `APP_PASSWORD` no revoca cookies existentes.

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
no abre PostgreSQL ni utiliza credenciales. Comprueba nueve vistas en anchos
320, 390, 768 y 1440, formularios, filtros, confirmaciones, errores y estados
vacíos. Genera capturas en `.astro/ui-review/` (ignorado por Git). Usa Chrome
en la ruta habitual de Windows; `CHROME_PATH` permite indicar otro ejecutable.
Esta comprobación no sustituye una integración con Cloudflare y el VPS.

**No se ha desplegado esta migración.** Cuando decidas desplegar:

```sh
npx wrangler login
npx wrangler secret put APP_PASSWORD
npx wrangler secret put SESSION_SECRET
npm test
npm run check
npm run deploy
```

`deploy` vuelve a construir y ejecuta `wrangler deploy`, usando el Worker y
los bindings de la configuración generada. Configurar los secretos para el
mismo Worker y cuenta. Luego asociar el dominio al Worker en Cloudflare y
comprobar login, consulta de categorías, creación/edición/eliminación de un
gasto y una transferencia, filtros y saldo acumulado.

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

- 32 pruebas pasan, conservando las 28 originales. `astro check`: 0 errores,
  warnings o hints.
- Build SSR de Cloudflare completado. Auditoría tras actualizar dependencias
  compatibles: 0 vulnerabilidades reportadas.
- `wrangler deploy --dry-run` completado: paquete válido y bindings
  `HYPERDRIVE`, `LOGIN_LIMITER` y `ASSETS` reconocidos. Sin publicación.
- Comprobación de UI con fixtures locales y Chrome: 36 combinaciones de
  pantalla/ancho sin desbordamientos, además de pruebas de interacción.
- No quedan dependencias funcionales del intermediario anterior ni referencias
  a las estructuras SQL retiradas en `src/`.
- **Pendiente de prueba de integración real**: no hay `.dev.vars` configurado
  en esta sesión y Windows bloquea `workerd.exe` por Control de aplicaciones
  (`Failed to start ProxyWorker: spawn UNKNOWN`). No se pudo iniciar el
  runtime local ni validar consultas contra el VPS, cookies en navegador o
  los flujos CRUD completos. Las pruebas de servicios simulan el cliente pg;
  no validan la ejecución de SQL en PostgreSQL.
- Para terminar esa comprobación, usar un entorno que permita ejecutar el
  runtime de Cloudflare, configurar los dos secretos, autenticar Wrangler y
  arrancar con los comandos anteriores. No hay migraciones que ejecutar.
