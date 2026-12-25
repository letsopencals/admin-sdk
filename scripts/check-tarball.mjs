#!/usr/bin/env node
// Packs the package and checks the tarball the way a stranger's project would use it: the exact file list, publint,
// are-the-types-wrong, every export imported in plain Node, and a small consumer typechecked against the install.
//   npm run check:tarball
// Runs on the Node version it is started with: `npx -y node@20 scripts/check-tarball.mjs` checks Node 20.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { listFiles, packAndUnpack, root } from './pack.mjs';

const CONSUMER = `
import {
	createAdminClient, isOpencalsAdminError, paginate, parseWebhook, type Appointment, type WebhookPayload,
} from '@opencals/admin-sdk';

const admin = createAdminClient({ token: 'token' });

export async function names(): Promise<string[]> {
	const { data: store } = await admin.store.get();
	const result: string[] = [store.id];
	for await (const appointment of paginate(admin.appointments.list, { limit: 10 })) {
		const typed: Appointment = appointment;
		result.push(typed.id);
	}
	// @ts-expect-error: the client is typed, so an unknown field is refused
	store.notAField;
	return result;
}

export function topic(body: string, headers: Headers): WebhookPayload['topic'] {
	return parseWebhook(body, headers, 'secret').topic;
}

export const code = (error: unknown) => (isOpencalsAdminError(error) ? error.code : null);
`;

const IMPORT_EVERY_EXPORT = `
const { default: manifest } = await import('@opencals/admin-sdk/package.json', { with: { type: 'json' } });
for (const entry of Object.keys(manifest.exports).filter((path) => !path.endsWith('.json'))) {
	const names = Object.keys(await import(manifest.name + entry.slice(1)));
	if (names.length === 0) throw new Error(entry + ' exports nothing');
	console.log('  ' + entry + ': ' + names.length + ' exports');
}
`;

function checkFileList(packageDir) {
	const modules = listFiles(join(root, 'src')).map((file) => file.replace(/\.ts$/, ''));
	const expected = new Set([
		...['CHANGELOG.md', 'LICENSE', 'README.md', 'package.json'],
		...modules.flatMap((module) => [`dist/${module}.js`, `dist/${module}.d.ts`]),
	]);
	const packed = new Set(listFiles(packageDir));
	const problems = [
		...[...packed].filter((file) => !expected.has(file)).map((file) => `unexpected ${file}`),
		...[...expected].filter((file) => !packed.has(file)).map((file) => `missing ${file}`),
		...[...packed]
			.filter((file) => file.endsWith('.js') && readFileSync(join(packageDir, file), 'utf8').includes('//# sourceMappingURL'))
			.map((file) => `source map comment in ${file}`),
	];
	if (problems.length) throw new Error(`Wrong files in the tarball:\n  ${problems.join('\n  ')}`);
	console.log(`  ${packed.size} files, as expected`);
}

function installConsumer(dir, tarball) {
	const consumer = join(dir, 'consumer');
	mkdirSync(consumer);
	writeFileSync(join(consumer, 'package.json'), JSON.stringify({ name: 'consumer', private: true, type: 'module' }));
	writeFileSync(join(consumer, 'index.ts'), CONSUMER);
	run('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--silent', tarball], consumer);
	return consumer;
}

function typecheck(consumer) {
	const tsc = join(root, 'node_modules/typescript/bin/tsc');
	const options = ['--noEmit', '--strict', '--target', 'ES2022', '--lib', 'ES2022,DOM,DOM.Iterable'];
	for (const resolution of [
		['--module', 'NodeNext'],
		['--module', 'ESNext', '--moduleResolution', 'Bundler'],
	]) {
		run(process.execPath, [tsc, ...options, ...resolution, 'index.ts'], consumer);
	}
}

const run = (command, args, cwd = root) => execFileSync(command, args, { cwd, stdio: ['ignore', 'inherit', 'inherit'] });
const bin = (name) => join(root, 'node_modules/.bin', name);

function step(name, action) {
	console.log(name);
	return action();
}

const { dir, tarball, packageDir } = packAndUnpack();

try {
	step('File list', () => checkFileList(packageDir));
	step('publint', () => run(bin('publint'), ['run', tarball, '--strict']));
	// The package is ESM only, so the CommonJS resolution modes are left out.
	step('are-the-types-wrong', () => run(bin('attw'), [tarball, '--profile', 'esm-only']));
	const consumer = step('Install into an empty project', () => installConsumer(dir, tarball));
	step(`Import every export in Node ${process.version}`, () =>
		run(process.execPath, ['--input-type=module', '--eval', IMPORT_EVERY_EXPORT], consumer),
	);
	step('Typecheck a consumer', () => typecheck(consumer));
	console.log('The tarball is fine.');
} catch (error) {
	console.error(error.message);
	process.exitCode = 1;
} finally {
	rmSync(dir, { recursive: true, force: true });
}
