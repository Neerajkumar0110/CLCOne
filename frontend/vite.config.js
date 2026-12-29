import path from 'path';

import tailwindcss from '@tailwindcss/vite';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default ({ mode }) => {
  process.env = { ...process.env, ...loadEnv(mode, process.cwd()) };

  const proxy_url =
    process.env.VITE_DEV_REMOTE === 'remote'
      ? process.env.VITE_BACKEND_SERVER
      : 'http://localhost:8888/';

  const config = {
    plugins: [react(), tailwindcss()],
    resolve: {
      base: '/',
      alias: {
        '@': path.resolve(__dirname, 'src'),
      },
    },
    server: {
      port: 3000,
      proxy: {
        '/api': {
          target: proxy_url,
          changeOrigin: true,
          secure: false,
        },
        // Laptop-only: browser VS Code (code serve-web) on the same origin so
        // the CRM Code Editor page can show it in its iframe.
        '/code-local': {
          target: 'http://127.0.0.1:8896',
          changeOrigin: true,
          ws: true,
        },
      },
    },
    build: {
      // Split the big third-party libraries into their own cached chunks:
      // they change far less often than app code, so repeat visits load them
      // from browser cache and the app chunks download in parallel instead of
      // one huge bundle.
      rollupOptions: {
        output: {
          manualChunks: {
            react: ['react', 'react-dom', 'react-router-dom'],
            antd: ['antd', '@ant-design/icons'],
            charts: ['chart.js'],
          },
        },
      },
    },
  };
  return defineConfig(config);
};
