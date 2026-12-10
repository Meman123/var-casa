/// <reference types="astro/client" />
declare namespace App { interface Locals { session: import('./lib/types').Sesion } }
interface EnvVars {
	MEMAN_PASSWORD: string;
	PAYA_PASSWORD: string;
	SESSION_SECRET: string;
	HYPERDRIVE: { connectionString: string };
	LOGIN_LIMITER: { limit(options: { key: string }): Promise<{ success: boolean }> };
}
declare module 'cloudflare:workers' { export const env: EnvVars; }
