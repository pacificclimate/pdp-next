import { defineConfig, loadEnv } from 'vite';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

function localContentSidecarsPlugin(base) {
  const externalTextPath = new URL('./config/external-text.json', import.meta.url);
  const sources = new Map([
    [`${base}portal-meta/display-labels.json`, {
      path: new URL('./config/display-labels.json', import.meta.url),
      type: 'application/json',
    }],
    [`${base}external-text.json`, { path: externalTextPath, type: 'application/json' }],
  ]);
  const serveLabels = async (request, response, next) => {
    const source = sources.get(request.url?.split('?')[0]);
    if (!source) return next();
    try {
      const labels = await readFile(source.path, 'utf8');
      response.writeHead(200, {
        'cache-control': 'no-store',
        'content-type': `${source.type}; charset=utf-8`,
      });
      response.end(request.method === 'HEAD' ? undefined : labels);
    } catch (error) {
      response.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
      response.end(`Could not load local content sidecar: ${error.message}`);
    }
  };
  return {
    name: 'local-content-sidecars',
    configureServer(server) {
      server.middlewares.use(serveLabels);
    },
    configurePreviewServer(server) {
      server.middlewares.use(serveLabels);
    },
    async generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'external-text.json',
        source: await readFile(externalTextPath, 'utf8'),
      });
    },
  };
}

function runtimeConfigSource(environment) {
  return `window.PDP_RUNTIME_CONFIG = ${JSON.stringify({
    enabledPortals: environment.ENABLED_PORTALS || '',
    defaultPortal: environment.DEFAULT_PORTAL_ID || '',
    eezBoundariesUrl: environment.EEZ_BOUNDARIES_URL || '',
  })};\n`;
}

function runtimeConfigPlugin(base, source) {
  const runtimeConfigPath = `${base}runtime-config.js`;
  const serveRuntimeConfig = (request, response, next) => {
    if (request.url?.split('?')[0] !== runtimeConfigPath) return next();
    response.writeHead(200, {
      'cache-control': 'no-store',
      'content-type': 'text/javascript; charset=utf-8',
    });
    response.end(request.method === 'HEAD' ? undefined : source);
  };

  return {
    name: 'runtime-config',
    transformIndexHtml: {
      order: 'post',
      handler() {
        return [{
          tag: 'script',
          attrs: { src: runtimeConfigPath },
          injectTo: 'body',
        }];
      },
    },
    configureServer(server) {
      server.middlewares.use(serveRuntimeConfig);
    },
    configurePreviewServer(server) {
      server.middlewares.use(serveRuntimeConfig);
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'runtime-config.js',
        source,
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const environment = loadEnv(mode, process.cwd(), '');
  const rawBase = environment.PDP_VITE_BASE || '/pdp-next/';
  const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  const upstream = environment.PDP_DEV_UPSTREAM || 'https://beehive.pacificclimate.org';
  const host = environment.PDP_DEV_HOST || '127.0.0.1';
  const port = Number.parseInt(environment.PDP_DEV_PORT || '4173', 10);
  const backendProxy = { target: upstream, changeOrigin: true };
  const proxy = {
    '/pdp-next/portal-meta/': backendProxy,
    '/pdp-next/thredds/': backendProxy,
    '/pdp-next/ncpartitioner/': backendProxy,
    '/tiles/': backendProxy,
  };

  return {
    root: 'viewer',
    base,
    plugins: [
      runtimeConfigPlugin(base, runtimeConfigSource(environment)),
      localContentSidecarsPlugin(base),
    ],
    server: {
      host,
      port,
      strictPort: true,
      proxy,
    },
    preview: {
      host,
      port,
      strictPort: true,
      proxy,
    },
    build: {
      outDir: '../dist',
      emptyOutDir: true,
      rollupOptions: {
        input: {
          viewer: fileURLToPath(new URL('./viewer/index.html', import.meta.url)),
          howTo: fileURLToPath(new URL('./viewer/docs/how-to.html', import.meta.url)),
          bulkDownloads: fileURLToPath(new URL('./viewer/docs/bulk-downloads.html', import.meta.url)),
        },
      },
    },
    test: {
      include: ['../test/**/*.test.mjs'],
    },
  };
});
