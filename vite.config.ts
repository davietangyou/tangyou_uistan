import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, transformWithEsbuild, type Plugin } from 'vite';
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

/**
 * Build-only CSS bundler (Phase 2 A2):
 * Concatenates the 21 partials imported by public/styles/app.css in exact cascade
 * order followed by public/styles/tailwind.css, minifies with esbuild, emits a
 * single content-hashed /assets/app-<hash>.css (inherits immutable caching from
 * public/_headers), and rewrites dist/index.html to load fonts.css + the hashed
 * bundle without the 22 individual style preloads or @import waterfall.
 * Dev server (npm run dev) is untouched.
 */
function bundleAppCss(): Plugin {
  let bundledFileName = '';
  let bundledCss = '';
  let outDir = 'dist';

  return {
    name: 'bundle-app-css',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir || 'dist';
    },
    async buildStart() {
      const stylesDir = path.resolve(__dirname, 'public/styles');
      const appCss = fs.readFileSync(path.join(stylesDir, 'app.css'), 'utf8');
      const parts: string[] = [];
      const importRe = /@import\s+url\((["'])([^"']+)\1\)\s*;/g;
      let m: RegExpExecArray | null;
      while ((m = importRe.exec(appCss)) !== null) {
        const target = m[2];
        if (target.includes('fonts.css')) {
          const fontsPath = path.resolve(stylesDir, target);
          const fontsCss = fs.readFileSync(fontsPath, 'utf8').replace(/url\(\.\/woff2\//g, 'url(../fonts/noto-sans-hk-tc/woff2/');
          parts.push(fontsCss);
          continue;
        }
        const filePath = path.resolve(stylesDir, target);
        parts.push(fs.readFileSync(filePath, 'utf8'));
      }
      // Match exact runtime DOM cascade order: tailwind.css comes after app.css
      parts.push(fs.readFileSync(path.join(stylesDir, 'tailwind.css'), 'utf8'));

      const combined = parts.join('\n');
      const minified = await transformWithEsbuild(combined, 'app.css', {
        loader: 'css',
        minify: true,
        legalComments: 'none',
      });
      bundledCss = minified.code;
      const hash = crypto.createHash('sha256').update(bundledCss).digest('hex').slice(0, 8);
      bundledFileName = `assets/app-${hash}.css`;
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: bundledFileName,
        source: bundledCss,
      });
    },
    transformIndexHtml(html) {
      // Remove all individual /styles/*.css preload tags and app.css/tailwind.css stylesheet tags,
      // replacing with direct fonts.css + hashed app-<hash>.css in exact cascade order.
      let out = html.replace(/[ \t]*<link\s+rel="preload"\s+as="style"\s+href="[^"]*(?:styles\/[^"]+|fonts\.css)">\r?\n?/g, '');
      out = out.replace(
        /<link\s+rel="stylesheet"\s+href="([^"]*)styles\/app\.css">/,
        `<link rel="stylesheet" href="$1${bundledFileName}">`,
      );
      out = out.replace(/^\s*<link\s+rel="stylesheet"\s+href="[^"]*styles\/tailwind\.css">\s*\r?\n?/gm, '');
      return out;
    },
    closeBundle() {
      // Remove unhashed dist/styles/ copies now superseded by dist/assets/app-<hash>.css
      const distStyles = path.resolve(__dirname, outDir, 'styles');
      if (fs.existsSync(distStyles)) {
        fs.rmSync(distStyles, { recursive: true, force: true });
      }
      const distFontsCss = path.resolve(__dirname, outDir, 'fonts/noto-sans-hk-tc/fonts.css');
      if (fs.existsSync(distFontsCss)) {
        fs.rmSync(distFontsCss, { force: true });
      }
      // Capacitor iOS bundle does not expose the clinical ?review_packet web route;
      // drop ~1.5 MB of static review-packet JSON/CSV from native builds only (Web untouched).
      if (process.env.VITE_APP_SHELL === 'capacitor') {
        const distReview = path.resolve(__dirname, outDir, 'review-packet');
        if (fs.existsSync(distReview)) {
          fs.rmSync(distReview, { recursive: true, force: true });
        }
      }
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
  plugins: [compileTailwindOffline(), bundleAppCss(), react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
});
