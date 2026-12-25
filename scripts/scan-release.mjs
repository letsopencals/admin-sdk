#!/usr/bin/env node
// Scans what would become public, the repository's files, its history and the unpacked npm tarball, with gitleaks and
// the denylist.
// Prints file, line and kind, never the matched text.
//   npm run scan:release
// RELEASE_SCAN_TERMS_FILE names a file outside the repository with more words to refuse, one per line.
// `npm run scan:before-release`, run by hand, is the same scan and fails when that file isn't set (--require-terms).
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { scanText, termRules } from './denylist.mjs';
import { historyTexts } from './history.mjs';
import { listFiles, packAndUnpack, root } from './pack.mjs';

/** Tracked files and new ones that aren't ignored, so a leak is found before it is committed. */
function copyRepositoryFiles(target) {
	const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root })
		.toString()
		.split('\0')
		.filter((file) => file && existsSync(join(root, file)));
	for (const file of files) {
		mkdirSync(dirname(join(target, file)), { recursive: true });
		cpSync(join(root, file), join(target, file));
	}
}

function readExtraRules() {
	const file = process.env.RELEASE_SCAN_TERMS_FILE;
	if (!file && process.argv.includes('--require-terms')) throw new Error('RELEASE_SCAN_TERMS_FILE is not set');
	if (!file) {
		console.log('RELEASE_SCAN_TERMS_FILE is not set: no extra terms are checked.');
		return [];
	}
	const rules = termRules(readFileSync(file, 'utf8'));
	if (rules.length === 0) throw new Error('RELEASE_SCAN_TERMS_FILE has no terms in it');
	return rules;
}

/** The scanned folder can't weaken the scan: its own gitleaks config, ignore file and allow comments are not used. */
function gitleaks(workDir, target, source = ['dir', target]) {
	const config = join(workDir, 'gitleaks.toml');
	const report = join(workDir, 'gitleaks.json');
	const noIgnores = join(workDir, 'no-ignores');
	mkdirSync(noIgnores, { recursive: true });
	writeFileSync(config, '[extend]\nuseDefault = true\n');
	rmSync(report, { force: true });
	const { error, status, stderr } = spawnSync(
		'gitleaks',
		[
			...[...source, '--config', config, '--gitleaks-ignore-path', noIgnores, '--ignore-gitleaks-allow'],
			...['--redact', '--no-banner', '--exit-code', '0', '--report-format', 'json', '--report-path', report],
		],
		{ encoding: 'utf8' },
	);
	if (error || status !== 0 || !existsSync(report)) throw new Error(`gitleaks did not run: ${error?.message ?? stderr}`);
	return JSON.parse(readFileSync(report, 'utf8')).map(({ File, StartLine, RuleID, Commit }) => ({
		file: Commit ? `history commit ${Commit.slice(0, 12)} ${File}` : relative(target, File),
		line: StartLine,
		kind: `gitleaks ${RuleID}`,
	}));
}

function denylist(target, extraRules) {
	return listFiles(target).flatMap((file) => [
		// The path itself may be the leak, so it isn't printed.
		...scanText(file, extraRules).map(({ kind }) => ({ file: '(a file name)', line: 0, kind })),
		...scanText(readFileSync(join(target, file), 'utf8'), extraRules).map((finding) => ({ file, ...finding })),
	]);
}

function historyFindings(workDir, extraRules) {
	return [
		...gitleaks(workDir, root, ['git', root, '--log-opts=--all -m']),
		...historyTexts(root).flatMap(({ place, text }) =>
			scanText(text, extraRules).map((finding) => ({ file: place, ...finding })),
		),
	];
}

function printFindings(name, findings) {
	console.log(`${name}, ${findings.length} findings`);
	for (const { file, line, kind } of findings) console.log(`  ${file}:${line} ${kind}`);
	if (findings.length) process.exitCode = 1;
}

const extraRules = readExtraRules();
const { dir, packageDir } = packAndUnpack();

try {
	const repository = join(dir, 'repository');
	copyRepositoryFiles(repository);

	for (const [name, target] of [
		['repository', repository],
		['tarball', packageDir],
	]) {
		printFindings(`${name}: ${listFiles(target).length} files`, [...gitleaks(dir, target), ...denylist(target, extraRules)]);
	}
	printFindings('history', historyFindings(dir, extraRules));
} finally {
	rmSync(dir, { recursive: true, force: true });
}
