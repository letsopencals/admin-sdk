// Builds and packs the package as npm would publish it, and unpacks the tarball for the release checks.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** `prepack` runs the build. The caller deletes `dir`. */
export function packAndUnpack() {
	const dir = mkdtempSync(join(tmpdir(), 'admin-sdk-release-'));
	execFileSync('npm', ['pack', '--pack-destination', dir], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
	const tarball = join(dir, readdirSync(dir).find((name) => name.endsWith('.tgz')));
	const unpacked = join(dir, 'unpacked');
	mkdirSync(unpacked);
	execFileSync('tar', ['-xzf', tarball, '-C', unpacked]);
	return { dir, tarball, packageDir: join(unpacked, 'package') };
}

export const listFiles = (dir) =>
	readdirSync(dir, { recursive: true, withFileTypes: true })
		.filter((entry) => !entry.isDirectory())
		.map((entry) => join(entry.parentPath ?? entry.path, entry.name).slice(dir.length + 1))
		.sort();
