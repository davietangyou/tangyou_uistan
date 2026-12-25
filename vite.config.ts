import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function compileTailwindOffline(): Plugin {
  const compile = () => {
    const bin = path.resolve(
      __dirname,
      'node_modules/.bin',
      process.platform === 'win32' ? 'tailwindcss.cmd' : 'tailwindcss',
    );
    execFileSync(
      bin,
      ['-i', 'styles/tailwind.input.css', '-o', 'public/styles/tailwind.css', '--minify'],
      { cwd: __dirname, stdio: 'pipe' },
    );
  };
  return {
    name: 'compile-tailwind-offline',
    buildStart() {
      compile();
    },
    configureServer() {
      compile();
    },
  };
}

export default defineConfig({
  server: {
    port: 3000,
    host: '0.0.0.0',
    strictPort: true,
    allowedHosts: true,
  },
  base: '',
  plugins: [compileTailwindOffline(), react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
});
