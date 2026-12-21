/**
 * Audit ESM import specifiers and smoke-import the compiled API.
 *
 * Relative imports under api/, drizzle/, and shared/ must use a .js
 * specifier that resolves to a real source file. Bare package specifiers
 * must not have a trailing .js unless the package name itself ends in .js
 * (for example "ical.js", never "ical.js.js" or "mysql2/promise.js").
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { builtinModules } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceExts = new Set(['.ts', '.tsx', '.mts', '.js', '.mjs', '.cjs']);
const relativeRoots = ['api', 'drizzle', 'shared'];
const builtins = new Set(builtinModules);

const failures = [];

function walk(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, acc);
    else if (sourceExts.has(path.extname(entry.name))) acc.push(full);
  }
  return acc;
}

function stripComments(source) {
  let out = '';
  let i = 0;
  let state = 'code';
  while (i < source.length) {
    const two = source.slice(i, i + 2);
    const ch = source[i];
    if (state === 'code') {
      if (two === '//') {
        state = 'line';
        i += 2;
        continue;
      }
      if (two === '/*') {
        state = 'block';
        i += 2;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') {
        state = ch;
        out += ch;
        i += 1;
        continue;
      }
      out += ch;
      i += 1;
      continue;
    }
    if (state === 'line') {
      if (ch === '\n') {
        state = 'code';
        out += ch;
      }
      i += 1;
      continue;
    }
    if (state === 'block') {
      if (two === '*/') {
        state = 'code';
        i += 2;
        continue;
      }
      if (ch === '\n') out += '\n';
      i += 1;
      continue;
    }
    out += ch;
    if (ch === '\\') {
      out += source[i + 1] ?? '';
      i += 2;
      continue;
    }
    if (ch === state) state = 'code';
    i += 1;
  }
  return out;
}

function specifiersIn(source) {
  const cleaned = stripComments(source);
  const found = [];
  const patterns = [
    /\bfrom\s+['"]([^'"]+)['"]/g,
    /\bimport\s+['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const pattern of patterns) {
    for (const match of cleaned.matchAll(pattern)) found.push(match[1]);
  }
  return found;
}

function packageName(specifier) {
  if (specifier.startsWith('@')) {
    const [scope, name] = specifier.split('/');
    return name ? `${scope}/${name}` : specifier;
  }
  return specifier.split('/')[0];
}

function isBuiltin(specifier) {
  if (specifier.startsWith('node:')) return true;
  return builtins.has(specifier);
}

function relativeResolves(fromFile, specifier) {
  const base = path.resolve(path.dirname(fromFile), specifier);
  const candidates = new Set([base]);
  if (base.endsWith('.js')) {
    candidates.add(base.replace(/\.js$/, '.ts'));
    candidates.add(base.replace(/\.js$/, '.tsx'));
    candidates.add(base.replace(/\.js$/, '.mts'));
  } else if (base.endsWith('.mjs')) {
    candidates.add(base.replace(/\.mjs$/, '.mts'));
  }
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return true;
  }
  return false;
}

function needsRelativeJs(file) {
  const rel = path.relative(root, file);
  return relativeRoots.some(dir => rel === dir || rel.startsWith(dir + path.sep));
}

const scanFiles = [
  ...walk(path.join(root, 'api')),
  ...walk(path.join(root, 'drizzle')),
  ...walk(path.join(root, 'shared')),
  ...walk(path.join(root, 'server')),
  ...fs.readdirSync(root)
    .filter(name => sourceExts.has(path.extname(name)))
    .map(name => path.join(root, name)),
];

for (const file of scanFiles) {
  const source = fs.readFileSync(file, 'utf8');
  for (const specifier of specifiersIn(source)) {
    const where = `${path.relative(root, file)} -> ${specifier}`;
    if (specifier.startsWith('.')) {
      if (!needsRelativeJs(file)) continue;
      if (!/\.(js|mjs|cjs|json|node)$/.test(specifier)) {
        failures.push(`relative import is missing a .js extension: ${where}`);
        continue;
      }
      if (!relativeResolves(file, specifier)) {
        failures.push(`relative import does not resolve to a file: ${where}`);
      }
      continue;
    }
    if (isBuiltin(specifier)) continue;
    if (specifier.endsWith('.js.js')) {
      failures.push(`package specifier has a doubled .js extension: ${where}`);
      continue;
    }
    if (!specifier.endsWith('.js')) continue;
    const name = packageName(specifier);
    if (specifier.includes('/') || !name.endsWith('.js')) {
      failures.push(`bare package specifier must not end in .js: ${where}`);
    }
  }
}

function compileApi() {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hotel-esm-'));
  const files = [
    ...walk(path.join(root, 'api')).filter(file => file.endsWith('.ts')),
    ...walk(path.join(root, 'drizzle')).filter(file => file.endsWith('.ts')),
    ...walk(path.join(root, 'shared')).filter(file => file.endsWith('.ts')),
    path.join(root, 'vite.config.ts'),
  ];
  const tsc = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc');
  const result = spawnSync(
    process.execPath,
    [
      tsc,
      '--pretty', 'false',
      '--noCheck',
      '--target', 'ES2022',
      '--module', 'ESNext',
      '--moduleResolution', 'bundler',
      '--esModuleInterop',
      '--skipLibCheck',
      '--outDir', outDir,
      '--rootDir', root,
      '--rewriteRelativeImportExtensions',
      ...files,
    ],
    { cwd: root, encoding: 'utf8' }
  );
  if (result.status !== 0) {
    failures.push(`tsc emit failed:\n${result.stdout}\n${result.stderr}`);
    return null;
  }
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  fs.symlinkSync(path.join(root, 'node_modules'), path.join(outDir, 'node_modules'));
  return outDir;
}

const outDir = failures.length === 0 ? compileApi() : null;

if (outDir) {
  const indexJs = path.join(outDir, 'api', 'index.js');
  const indexSource = fs.readFileSync(indexJs, 'utf8');
  if (indexSource.includes('adapters/express.js') || indexSource.includes('adapters/fetch.js')) {
    failures.push('compiled api/index.js rewrote a @trpc/server adapter import to a .js subpath');
  }
  if (!indexSource.includes("@trpc/server/adapters/fetch'")) {
    failures.push('compiled api/index.js is missing @trpc/server/adapters/fetch');
  }

  const compiled = walk(path.join(outDir, 'api'))
    .concat(walk(path.join(outDir, 'drizzle')))
    .concat(walk(path.join(outDir, 'shared')))
    .filter(file => file.endsWith('.js'));

  for (const file of compiled) {
    try {
      await import(pathToFileURL(file).href);
    } catch (error) {
      const code = error && error.code ? error.code : 'ERR';
      failures.push(`${code} importing ${path.relative(outDir, file)}: ${error.message}`);
    }
  }
}

if (failures.length > 0) {
  console.error(`ESM import verification failed (${failures.length}):`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log('ESM import verification passed.');
console.log('Compiled API modules imported without ERR_PACKAGE_PATH_NOT_EXPORTED or ERR_MODULE_NOT_FOUND.');
