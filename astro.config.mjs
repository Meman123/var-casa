// @ts-check
import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';

// https://astro.build/config
export default defineConfig({
	output: 'server',
	// La autenticación usa nuestra cookie firmada. Evita que el adapter
	// aprovisione un KV de sesiones que esta aplicación no utiliza.
	session: { driver: { entrypoint: 'unstorage/drivers/memory' } },
	adapter: cloudflare({
		imageService: 'compile',
	}),
});
