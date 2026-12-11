/** Registro único; las páginas y operaciones financieras requieren siempre red. */
export function registrarPwa() {
	if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
	const registrar = async () => {
		try {
			const registro = await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
			let ultimaRevision = Date.now();
			document.addEventListener('visibilitychange', () => {
				if (document.visibilityState !== 'visible' || Date.now() - ultimaRevision < 60 * 60 * 1000) return;
				ultimaRevision = Date.now();
				void registro.update().catch(() => {});
			});
		} catch { console.warn('PWA: no se pudo registrar el Service Worker.'); }
	};
	if (document.readyState === 'complete') void registrar();
	else window.addEventListener('load', () => void registrar(), { once: true });
}
