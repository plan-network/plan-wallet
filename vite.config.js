import { defineConfig } from 'vite';
import { nodePolyfills } from 'vite-plugin-node-polyfills';

export default defineConfig({
  plugins: [
    nodePolyfills({
      include: ['buffer', 'crypto', 'stream', 'util', 'process', 'events'],
      globals: { Buffer: true, global: true, process: true },
    }),
  ],
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
  },
  server: {
    port: 5174,
    proxy: {
      '/rpc': { target: 'http://127.0.0.1:26657', changeOrigin: true, rewrite: (p) => p.replace(/^\/rpc/, '') },
      '/rest': { target: 'http://127.0.0.1:1317', changeOrigin: true, rewrite: (p) => p.replace(/^\/rest/, '') },
      '/api': { target: 'http://127.0.0.1:3089', changeOrigin: true },
    },
  },
});
