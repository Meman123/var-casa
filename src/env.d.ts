/// <reference types="astro/client" />
declare namespace App { interface Locals { session: import('./lib/types').Sesion; cfContext?: import('./lib/notifications').ContextoSegundoPlano } }
interface EnvVars {
	MEMAN_PASSWORD: string;
	PAYA_PASSWORD: string;
	SESSION_SECRET: string;
	VAR_CASA_WEBHOOK_URL?: string;
	VAR_CASA_WEBHOOK_SECRET?: string;
	HYPERDRIVE: { connectionString: string };
	LOGIN_LIMITER: { limit(options: { key: string }): Promise<{ success: boolean }> };
}
declare module 'cloudflare:workers' { export const env: EnvVars; }
