## Development

When starting the dev server, use background mode:

```
astro dev --background
```

Manage the background server with `astro dev stop`, `astro dev status`, and `astro dev logs`.

## Documentation

Full documentation: https://docs.astro.build

Consult these guides before working on related tasks:

- [Adding pages, dynamic routes, or middleware](https://docs.astro.build/en/guides/routing/)
- [Working with Astro components](https://docs.astro.build/en/basics/astro-components/)
- [Using React, Vue, Svelte, or other framework components](https://docs.astro.build/en/guides/framework-components/)
- [Adding or managing content](https://docs.astro.build/en/guides/content-collections/)
- [Adding styles or using Tailwind](https://docs.astro.build/en/guides/styling/)
- [Supporting multiple languages](https://docs.astro.build/en/guides/internationalization/)

## var-casa: convenciones del proyecto

### Arquitectura
- Astro 7 en modo SSR (`output: 'server'`) con `@astrojs/cloudflare` como adapter. No es un sitio estático.
- Aplicación full-stack: PostgreSQL 16 existente mediante `pg` y Cloudflare Hyperdrive (`HYPERDRIVE`). No crear otra base ni ejecutar migraciones del esquema. `src/lib/db.ts` gestiona conexiones por petición; `src/lib/services.ts` centraliza SQL parametrizado y negocio para SSR y API.
- Sin Tailwind. Estilos con bloques `<style>` scoped de Astro + variables CSS globales en `src/styles/global.css`.
- Sin React/Vue/Svelte: toda la interactividad (sliders, tabs, animaciones) se hace con `<script>` de Astro (vanilla TS del lado del cliente).
- Sin Auth.js: autenticación individual desde un único campo de contraseña (`MEMAN_PASSWORD` / `PAYA_PASSWORD`, distintas) y cookie httpOnly firmada con identidad, manejada en `src/lib/session.ts` y verificada en `src/middleware.ts`. Mismos permisos para ambos.

### Variables de entorno (Cloudflare Workers)
**Importante:** en `@astrojs/cloudflare` (Astro 7 / adapter v14+), `Astro.locals.runtime.env` fue removido. Las variables de entorno se acceden así:

```ts
import { env } from 'cloudflare:workers';
// env.HYPERDRIVE.connectionString, env.MEMAN_PASSWORD, env.PAYA_PASSWORD, env.SESSION_SECRET
```

Esto aplica tanto en páginas `.astro` como en rutas API y middleware. El módulo `cloudflare:workers` está declarado manualmente en `src/env.d.ts` (no se usa el paquete `@cloudflare/workers-types` completo porque pisa tipos globales del DOM como `HTMLElement`/`Response` y genera falsos positivos de TypeScript).

Variables requeridas:
- `MEMAN_PASSWORD` y `PAYA_PASSWORD`: contraseñas individuales distintas, solo servidor. `APP_PASSWORD` ya no se usa; no eliminar el secreto remoto automáticamente.
- `SESSION_SECRET`: string aleatorio largo para firmar la cookie de sesión (ej: `openssl rand -hex 32`).

En desarrollo local, los secretos se definen en `.dev.vars` (no se commitea). En producción se configuran como Secrets del Worker. Bindings en `wrangler.jsonc`: `HYPERDRIVE` (conexión privada existente, caché desactivada) y `LOGIN_LIMITER`. Activar `nodejs_compat`. El adapter genera el Worker y sus assets; desplegar con Wrangler, no como Pages.

### Estructura de carpetas
- `src/lib/`: `db.ts`, `services.ts`, `finance.ts`, `validation.ts`, `http.ts`, `errors.ts`, `types.ts`, `format.ts`, `security.ts`, `session.ts`.
- `src/components/`: tarjetas, resumen mensual, panel con filtros y formularios de gastos, categorías y transferencias.
- `src/layouts/BaseLayout.astro`: shell con header, nav inferior y toggle de tema.
- `src/pages/api/`: endpoints que llaman a los servicios internos. No exponer secretos al navegador.

### Reglas de negocio
- Tablas de negocio: `categorias`, `gastos`, `pagos_saldo` y `plantilla_conceptos`. Auditoría existente en `public.audit_log`, solo SELECT/INSERT; no modificar su estructura ni trigger inmutable. Los meses son filtros de fecha, sin estados ni cierre.
- Plantillas 1.2: conceptos genéricos por categoría, sin entidad adicional. `templates.ts` calcula con pesos enteros bigint; el servidor consulta precios vigentes y exige revisión HMAC del catálogo (`SESSION_SECRET`) antes de crear un gasto calculado. Un cambio devuelve 409 y exige confirmación, sin guardar. La edición usa exclusivamente precios históricos persistidos en `gastos.detalle_plantilla`; modo manual explícito guarda NULL. Auditoría de conceptos como `plantilla_concepto` con create/update; desactivar/reactivar es update. No crear datos iniciales ni ejecutar migraciones.
- Cada mutación y su auditoría deben usar la misma transacción y conexión mediante `audit.ts`. Snapshots completos desde PostgreSQL y bloqueo de fila antes de editar/eliminar. Sin cambios efectivos, sin evento. Actor y origen se obtienen en el servidor; nunca del payload.
- Saldo global independiente del mes; separar desembolsos, responsabilidades y transferencias.
- V1.4: importes en pesos enteros, como strings decimales `.00` por compatibilidad; cálculos en pesos `bigint` y distribución por resto mayor. Empate al pagador; conjunto por paridad del día (par Meman, impar Paula), también para desembolso 50/50. Responsabilidades persistidas como fuente de verdad, solo recalcular al cambiar monto/fecha/pagador/porcentajes. Ver `finance.ts`, `sql/` y README. La migración se entrega para ejecución manual del propietario; no ejecutarla desde el agente.
- Fecha funcional en `America/Bogota`, moneda COP. Edición permitida en todas las fechas.
- No reintroducir presupuestos, recurrencias, gamificación, ingresos ni otros elementos fuera del MVP. PWA 1.5: Service Worker nativo con caché limitada a offline e iconos; HTML/API siempre en red, sin guardar datos financieros ni interceptar escrituras. Ver README.
- Todas las modificaciones exigen origen propio; APIs privadas devuelven 401 JSON sin sesión. Login limitado mediante binding de Cloudflare.

### Verificación
Antes de dar por buena una tarea, correr `npm test`, `npm run check` (astro check) y `npm run build`. No desplegar sin instrucción explícita.
