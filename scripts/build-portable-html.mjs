import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import * as esbuild from 'esbuild';

const root = process.cwd();
const tempOut = path.join(root, 'dist-portable');
const publicOut = path.join(root, 'public', 'shadow_forge_portable.html');

try {
  console.log('Building Shadow Forge bundle...');
  execSync('npx vite build --outDir dist-portable --emptyOutDir --minify false', {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, NODE_ENV: 'production' },
  });

  const assetsDir = path.join(tempOut, 'assets');
  const assetFiles = fs.readdirSync(assetsDir);
  const cssFile = assetFiles.find((f) => f.endsWith('.css'));
  const jsFile = assetFiles.find((f) => f.endsWith('.js'));

  if (!jsFile) {
    throw new Error('Could not find compiled JS bundle in dist-portable/assets');
  }

  const rawCss = cssFile ? fs.readFileSync(path.join(assetsDir, cssFile), 'utf8') : '';
  const jsEntry = path.join(assetsDir, jsFile);

  // Convert bundled ESM to self-contained minified IIFE so it works even over file://
  const iifeResult = await esbuild.build({
    entryPoints: [jsEntry],
    bundle: true,
    write: false,
    format: 'iife',
    minify: true,
    define: {
      'import.meta.env': JSON.stringify({ PROD: true, DEV: false, MODE: 'production' }),
    },
  });

  const safeCss = rawCss.replace(/<\/style/gi, '<\\/style');
  const safeJs = iifeResult.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');

  const rawHtml = fs.readFileSync(path.join(tempOut, 'index.html'), 'utf8');
  let finalHtml = rawHtml
    .replace(/<script\b[^>]*type=["']module["'][^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<link\b[^>]*rel=["']modulepreload["'][^>]*>/gi, '')
    .replace(/<link\b[^>]*rel=["']stylesheet["'][^>]*href=["'](?:\.?\/)?assets\/[^"']+["'][^>]*>/gi, '');

  finalHtml = finalHtml.replace('</head>', () => `  <style>\n${safeCss}\n  </style>\n</head>`);
  finalHtml = finalHtml.replace('</body>', () => `  <script>\n${safeJs}\n  </script>\n</body>`);

  fs.mkdirSync(path.dirname(publicOut), { recursive: true });
  fs.writeFileSync(publicOut, finalHtml, 'utf8');
  console.log(`Portable HTML generated at ${publicOut} (${(finalHtml.length / 1024).toFixed(1)} KB)`);
} finally {
  if (fs.existsSync(tempOut)) {
    fs.rmSync(tempOut, { recursive: true, force: true });
  }
}
