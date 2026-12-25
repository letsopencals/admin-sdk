import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as joinPath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { scanText, termRules } from '../scripts/denylist.mjs';
import { gitleaks } from '../scripts/gitleaks.mjs';
import { historyFindings } from '../scripts/history.mjs';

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
		['private repository', join('https://raw.githubusercontent.com/letsopencals', '/some-private-repo/main/x')],
		['private repository', join('https://api.github.com/repos/letsopencals', '/some-private-repo')],
		['private repository', join('https://codecov.io/gh/letsopencals', '/some-private-repo')],
		['private repository', join('pull request #1 from letsopencals', '/some-private-repo')],
		['private repository', join('Merge pull request #1 from letsopencals', '/some-branch and more')],
		['email address', join('noreply', '@github.com')],
		['email address', join('someone', '@gmail.com')],
		['email address', join('someone', '@opencals.com')],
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
		'@letsopencals/anything',
		'oca_token sk_your_key_id.your_secret oc_client_a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6',
		join('dependabot[bot] <support', '@github.com>'),
	])('allows: %s', (text) => {
		expect(scanText(text)).toEqual([]);
	});

	it.each(['oca', 'occ', 'ocr', 'odc', 'odt', 'oc_secret', 'ik', 'spk', 'whsec'])('finds an %s_ credential', (prefix) => {
		expect(scanText(join(prefix, '_a1b2c3d4e5f6a7b8c9d0'))).toEqual([{ line: 1, kind: 'Opencals credential' }]);
	});

	it.each(['sk', 'sfk', 'spk'])('finds an %s_ key with its secret', (prefix) => {
		const key = join(prefix, '_', 'a1b2c3d4'.repeat(4), '.c2VjcmV0dmFsdWVoZXJl');
		expect(scanText(key)).toEqual([{ line: 1, kind: 'Opencals credential' }]);
	});

	it('reads a lockfile without the rules for addresses and numbers', () => {
		const text = join('someone', '@gmail.com MIT/X', '11');
		expect(scanText(text)).toHaveLength(2);
		expect(scanText(text, [], 'package-lock.json')).toEqual([]);
		expect(scanText(join('https://github.com/letsopencals', '/some-private-repo'), [], 'package-lock.json')).toHaveLength(1);
	});

	it('reads extra terms up to a comment, and finds an accent however it is written', () => {
		const rules = termRules('# all of them\nBlue Door # a comment\nCaf\u00e9 Bleu\n');
		expect(rules).toHaveLength(2);
		expect(scanText('blue-door\nCafe\u0301 Bleu\nCaf\u00e9 Bleu', rules)).toHaveLength(3);
		expect(scanText('Caf\u00e9 Bleu', termRules('Cafe\u0301 Bleu'))).toHaveLength(1);
	});

	it('finds extra terms however they are joined, as whole words', () => {
		const rules = termRules('\nBlue Door\n');
		expect(scanText('blue-door\nBlueDoor\nblue doors\nBLUE  DOOR', rules).map((finding: { line: number }) => finding.line)).toEqual([1, 2, 4]);
	});

	it('does not match its own source', () => {
		expect(scanText(readFileSync(new URL('../scripts/denylist.mjs', import.meta.url), 'utf8'))).toEqual([]);
	});
});

const hasGitleaks = !spawnSync('gitleaks', ['version']).error;

// The CI job that scans installs gitleaks and runs these.
describe.skipIf(!hasGitleaks)('release scan of the history', () => {
	const SECRET = join('ghp', '_x7Kq2mVb9TzR4wYc6NsJ8dLf3GhP5aQe1UoZ');
	let dir: string;
	const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' });
	const write = (file: string, text: string) => writeFileSync(joinPath(dir, file), text);
	const commit = (message: string) => {
		git('add', '-A');
		git('commit', '--quiet', '--allow-empty', '-m', message);
	};
	/** Each kind found once, with its place but without the hash. */
	const found = (extraRules: ReturnType<typeof termRules> = []) => {
		const findings: { file: string; kind: string }[] = historyFindings(dir, extraRules);
		return [...new Set(findings.map(({ file, kind }) => `${file.replace(/ [\da-f]{7,}\b/, '')}: ${kind}`))].sort();
	};

	beforeEach(() => {
		dir = mkdtempSync(joinPath(tmpdir(), 'scan-history-'));
		git('init', '--quiet', '-b', 'main');
		git('config', 'user.name', 'Example');
		git('config', 'user.email', 'example@users.noreply.github.com');
		write('index.js', 'export {};\n');
		commit('Add a file');
	});
	afterEach(() => rmSync(dir, { recursive: true, force: true }));

	it('finds a deleted version, a message and a tag', () => {
		write('index.js', join('someone', `@gmail.com\n${SECRET}\n`));
		commit('Change a file');
		write('index.js', 'export {};\n');
		commit(join('Change it back\n\nsee the hand', `book ${SECRET}`));
		git('tag', '-a', 'v1', '-m', join('10.', `0.12.7 ${SECRET}`));

		expect(found()).toEqual([
			'history blob: email address',
			'history commit index.js: gitleaks github-pat',
			'history commit: gitleaks github-pat',
			'history commit: internal documentation',
			'history tag: gitleaks github-pat',
			'history tag: private IP address',
		]);
	});

	it("passes anyone's address as an author, but not ours or an extra term", () => {
		git('config', 'user.email', join('someone', '@gmail.com'));
		commit('Change nothing');
		expect(found()).toEqual([]);

		git('config', 'user.name', 'Blue Door');
		git('config', 'user.email', join('someone', '@opencals.com'));
		commit('Change nothing');
		expect(found(termRules('Blue Door'))).toEqual(['history commit: company email address', 'history commit: extra term']);
	});

	it('finds the old path of a renamed file and the name of a remote branch', () => {
		write('Blue Door.md', 'Some notes\n');
		commit('Add notes');
		renameSync(joinPath(dir, 'Blue Door.md'), joinPath(dir, 'notes.md'));
		commit('Rename the notes');
		git('update-ref', 'refs/remotes/origin/blue-door', 'HEAD');

		expect(found(termRules('Blue Door'))).toEqual(['history file names: extra term', 'history tag and branch names: extra term']);
	});

	it("passes GitHub's own merge commit at the tip of a branch", () => {
		git('config', 'user.name', 'GitHub');
		git('config', 'user.email', join('noreply', '@github.com'));
		commit(join('Merge pull request #1 from letsopencals', '/fix/some-branch\n\nFix something'));

		expect(found()).toEqual([]);
	});

	it('finds a secret in the history of a file marked as binary', () => {
		write('.gitattributes', '*.js -diff\n');
		write('index.js', `${SECRET}\n`);
		commit('Change a file');

		expect(found()).toEqual(['history commit index.js: gitleaks github-pat']);
	});

	it('reports a gitleaks ignore file, which could hide a secret', () => {
		write('.gitleaksignore', 'anything\n');
		commit('Ignore something');

		expect(gitleaks(dir)).toEqual([{ file: '.gitleaksignore', line: 1, kind: 'gitleaks ignore file' }]);
		expect(found()).toEqual(['.gitleaksignore: gitleaks ignore file']);
	});

	it('stops in a shallow clone', () => {
		commit('Change nothing');
		const shallow = joinPath(dir, 'shallow');
		execFileSync('git', ['clone', '--quiet', '--depth', '1', `file://${dir}`, shallow], { stdio: 'pipe' });

		expect(() => historyFindings(shallow)).toThrow('This clone is shallow');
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
