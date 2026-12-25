import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as joinPath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { scanText, termRules } from '../scripts/denylist.mjs';
import { historyTexts } from '../scripts/history.mjs';

// Joined at runtime, so the release scan doesn't stop on this file.
const join = (...parts: string[]) => parts.join('');

describe('release denylist', () => {
	it.each([
		['private repository', join('https://github.com/letsopencals', '/backend/pull/1')],
		['internal documentation', join('see the hand', 'book')],
		['internal host', join('https://dev', '.opencals.com')],
		['internal host', join('http://mysql.', 'internal:3306')],
		['private IP address', join('10.', '0.12.7')],
		['AWS ARN', join('arn:', 'aws:s3:::uploads')],
		['AWS host or bucket', join('uploads.s3.eu-west-2.', 'amazonaws.com')],
		['AWS host or bucket', join('https://s3.eu-west-2.', 'amazonaws.com/some-bucket')],
		['AWS host or bucket', join('https://s3.', 'amazonaws.com/some-bucket')],
		['AWS account id', join('123456', '789012')],
		['AWS account id', join('123456', '789012', '.dkr.ecr.eu-west-2.example')],
		['AWS account id', join('assets-', '123456', '789012', '-eu-west-2')],
		['local path', join('/Us', 'ers/someone/project')],
		['local path', join('/Us', 'ers/Anna/project')],
		['local path', join('C:', '\\Us', 'ers\\anna\\project')],
		['local path', join('C:', '\\\\Us', 'ers\\\\anna\\\\project')],
		['private repository', join('pull request #1 from letsopencals', '/some-private-repo')],
		['private repository', join('Merge pull request #1 from letsopencals', '/some-branch and more')],
		['email address', join('noreply', '@github.com')],
		['email address', join('someone', '@gmail.com')],
		['email address', join('someone', '@opencals.com')],
		['Opencals credential', join('oca', '_', 'a1b2c3d4e5f6a7b8c9d0')],
		['Opencals credential', join('odc', '_', 'a1b2c3d4e5f6a7b8c9d0')],
		['Opencals credential', join('odt', '_', 'a1b2c3d4e5f6a7b8c9d0')],
		['decision or finding number', join('decision ', '905')],
		['decision or finding number', join('X-', '12')],
	])('finds: %s', (kind, text) => {
		expect(scanText(`fine\n${text}`)).toEqual([{ line: 2, kind }]);
	});

	it.each([
		'https://github.com/letsopencals/admin-sdk.git',
		'https://api.opencals.com/admin/2027-01',
		'http://localhost:3000',
		'jane@example.com',
		'npm@11.21.3 actions/checkout@v6',
		'00000000-0000-4000-8000-000000000001',
		'X-Opencals-Event-Id',
		'0.123456789012',
		'+442071234567',
		'2f1c9f0e-5f0b-4c57-9d5e-123456789012',
		'https://api.opencals.com/users/someone/bookings',
		join('Merge pull request #1 from letsopencals', '/fix/some-branch'),
		join('GitHub <noreply', '@github.com>'),
		join('dependabot[bot] <support', '@github.com>'),
	])('allows: %s', (text) => {
		expect(scanText(text)).toEqual([]);
	});

	it('finds extra terms however they are joined, as whole words', () => {
		const rules = termRules('\nBlue Door\n');
		expect(scanText('blue-door\nBlueDoor\nblue doors\nBLUE  DOOR', rules).map((finding: { line: number }) => finding.line)).toEqual([1, 2, 4]);
	});

	it('does not match its own source', () => {
		expect(scanText(readFileSync(new URL('../scripts/denylist.mjs', import.meta.url), 'utf8'))).toEqual([]);
	});
});

describe('release scan of the history', () => {
	let dir: string;
	const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' });
	const commit = (message: string) => {
		git('add', '-A');
		git('commit', '--quiet', '--allow-empty', '-m', message);
	};
	const findings = (extraRules: ReturnType<typeof termRules> = []) =>
		historyTexts(dir).flatMap(({ place, text }) =>
			scanText(text, extraRules).map(({ kind }: { kind: string }) => `${place.replace(/ [\da-f]{7,}$/, '')}: ${kind}`),
		);

	beforeEach(() => {
		dir = mkdtempSync(joinPath(tmpdir(), 'scan-history-'));
		git('init', '--quiet', '-b', 'main');
		git('config', 'user.name', 'Example');
		git('config', 'user.email', 'example@users.noreply.github.com');
		writeFileSync(joinPath(dir, 'index.js'), 'export {};\n');
		commit('Add a file');
	});
	afterEach(() => rmSync(dir, { recursive: true, force: true }));

	it('finds a deleted version, an author, a message and a tag', () => {
		writeFileSync(joinPath(dir, 'index.js'), join('someone', '@gmail.com'));
		commit('Change a file');
		writeFileSync(joinPath(dir, 'index.js'), 'export {};\n');
		git('config', 'user.email', join('someone', '@gmail.com'));
		commit(join('see the hand', 'book'));
		git('config', 'user.email', 'example@users.noreply.github.com');
		git('tag', '-a', 'v1', '-m', join('10.', '0.12.7'));

		expect(new Set(findings())).toEqual(
			new Set([
				'history blob: email address',
				'history commit: email address',
				'history commit: internal documentation',
				'history tags and branches: internal documentation',
				'history tags and branches: private IP address',
			]),
		);
	});

	it('finds the old path of a renamed file', () => {
		writeFileSync(joinPath(dir, 'Blue Door.md'), 'Some notes\n');
		commit('Add notes');
		renameSync(joinPath(dir, 'Blue Door.md'), joinPath(dir, 'notes.md'));
		commit('Rename the notes');

		expect(findings(termRules('Blue Door'))).toEqual(['history file names: extra term']);
	});

	it("passes GitHub's own merge commit at the tip of a branch", () => {
		git('config', 'user.name', 'GitHub');
		git('config', 'user.email', join('noreply', '@github.com'));
		commit(join('Merge pull request #1 from letsopencals', '/fix/some-branch\n\nFix something'));

		expect(findings()).toEqual([]);
	});
});

describe('release scan with required terms', () => {
	const scan = (termsFile: string) =>
		spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/scan-release.mjs', import.meta.url)), '--require-terms'], {
			encoding: 'utf8',
			env: { ...process.env, RELEASE_SCAN_TERMS_FILE: termsFile },
		});

	it('fails when the file is not set or holds no terms', () => {
		const dir = mkdtempSync(joinPath(tmpdir(), 'scan-terms-'));
		const empty = joinPath(dir, 'terms.txt');
		writeFileSync(empty, '# nothing yet\n\n');

		expect(scan('')).toMatchObject({ status: 1, stderr: expect.stringContaining('RELEASE_SCAN_TERMS_FILE is not set') });
		expect(scan(empty)).toMatchObject({ status: 1, stderr: expect.stringContaining('has no terms in it') });
		rmSync(dir, { recursive: true, force: true });
	});
});
