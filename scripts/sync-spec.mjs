#!/usr/bin/env node
// Copies the committed admin spec from a backend checkout into spec/, then compares the backend's webhook topics with
// the SDK's hand-kept list. Regenerate afterwards with `npm run generate`.
//   npm run sync-spec -- <path to a backend checkout> [--skip-topics]
// --skip-topics copies the spec without the topic and reason checks (only for a checkout that predates them).
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const VERSION = '2027-01';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const skipTopics = args.includes('--skip-topics');
const backend = args.find((arg) => !arg.startsWith('--'));

if (!backend) {
	console.error('usage: npm run sync-spec -- <path to a backend checkout> [--skip-topics]');
	process.exit(1);
}

const source = join(resolve(backend), 'apps/backend/openapi/admin', `${VERSION}.json`);

if (!existsSync(source)) {
	console.error(`No admin spec at ${source}`);
	process.exit(1);
}

JSON.parse(readFileSync(source, 'utf8'));
copyFileSync(source, join(root, 'spec', `${VERSION}.json`));
console.log(`Copied ${source} -> spec/${VERSION}.json`);

const topicsFile = join(resolve(backend), 'apps/backend/src/modules/events/topics/topics.ts');

const topicsDir = dirname(topicsFile);
const topicKeysFile = join(topicsDir, 'topic-keys.ts');

if (skipTopics) {
	console.warn('--skip-topics: webhook topics and reasons not checked; check src/webhooks/topics.ts by hand.');
	process.exit(0);
}

for (const file of [topicsFile, topicKeysFile]) {
	if (!existsSync(file)) {
		console.error(`No ${file}: can't check src/webhooks/topics.ts. Pass --skip-topics to copy the spec anyway.`);
		process.exit(1);
	}
}

const topicsSource = readFileSync(topicsFile, 'utf8');
const keysSource = readFileSync(topicKeysFile, 'utf8');

// `NAME_TOPICS = { key: 'a/b', … }` constants, so `[NAME_TOPICS.key]` entries in TOPIC_KEYS can be resolved.
const constants = new Map();
for (const [, name, body] of topicsSource.matchAll(/export const (\w+) = \{([^}]*)\}/g)) {
	for (const [, key, topic] of body.matchAll(/(\w+): '([a-z_]+\/[a-z_]+)'/g)) constants.set(`${name}.${key}`, topic);
}

const topicKeysBody = keysSource.slice(keysSource.indexOf('TOPIC_KEYS'));
const subscribable = new Set(
	[...topicKeysBody.matchAll(/\[(\w+\.\w+)\]:/g)].map(([, ref]) => {
		if (!constants.has(ref)) throw new Error(`Can't resolve ${ref} in the backend's topics.ts`);
		return constants.get(ref);
	}),
);
const compliance = new Set(
	[...constants].filter(([ref]) => ref.startsWith('COMPLIANCE_TOPICS.')).map(([, topic]) => topic),
);

const sdkSource = readFileSync(join(root, 'src/webhooks/topics.ts'), 'utf8');
const listOf = (name) => {
	const start = sdkSource.indexOf(`export const ${name} = [`);
	const body = sdkSource.slice(start, sdkSource.indexOf('] as const', start));
	return new Set([...body.matchAll(/'([a-z_]+\/[a-z_]+)'/g)].map((match) => match[1]));
};

let failed = false;
for (const [name, backendSet] of [
	['SUBSCRIBABLE_TOPICS', subscribable],
	['COMPLIANCE_TOPICS', compliance],
]) {
	const sdkSet = listOf(name);
	const missing = [...backendSet].filter((topic) => !sdkSet.has(topic));
	const extra = [...sdkSet].filter((topic) => !backendSet.has(topic));

	if (missing.length || extra.length) {
		failed = true;
		console.error(`src/webhooks/topics.ts ${name} is out of date with the backend:`);
		if (missing.length) console.error(`  missing: ${missing.join(', ')}`);
		if (extra.length) console.error(`  not in the backend: ${extra.join(', ')}`);
	} else {
		console.log(`${name} match the backend (${sdkSet.size}).`);
	}
}

// Connection-revoked reasons: the backend's AppConnectionRevokedReason type against the SDK's list. The SDK may list
// a reason before the backend sends it (named here), never the other way round.
const SDK_AHEAD_REASONS = new Set([]);
const reasonsFile = join(resolve(backend), 'apps/backend/src/modules/app-platform/connections/types/app-connection.types.ts');

if (!existsSync(reasonsFile)) {
	failed = true;
	console.error(`No AppConnectionRevokedReason at ${reasonsFile}`);
} else {
	const reasonsSource = readFileSync(reasonsFile, 'utf8');
	const typeStart = reasonsSource.indexOf('export type AppConnectionRevokedReason');
	const typeBody = reasonsSource.slice(typeStart, reasonsSource.indexOf(';', typeStart));
	const backendReasons = new Set([...typeBody.matchAll(/'([a-z_]+)'/g)].map((match) => match[1]));
	const reasonsStart = sdkSource.indexOf('export const CONNECTION_REVOKED_REASONS = [');
	const reasonsBody = sdkSource.slice(reasonsStart, sdkSource.indexOf('] as const', reasonsStart));
	const sdkReasons = new Set([...reasonsBody.matchAll(/'([a-z_]+)'/g)].map((match) => match[1]));
	const missing = [...backendReasons].filter((reason) => !sdkReasons.has(reason));
	const extra = [...sdkReasons].filter((reason) => !backendReasons.has(reason) && !SDK_AHEAD_REASONS.has(reason));

	if (typeStart < 0 || backendReasons.size === 0 || missing.length || extra.length) {
		failed = true;
		console.error('src/webhooks/topics.ts CONNECTION_REVOKED_REASONS is out of date with the backend:');
		if (missing.length) console.error(`  missing: ${missing.join(', ')}`);
		if (extra.length) console.error(`  not in the backend: ${extra.join(', ')}`);
	} else {
		const ahead = [...sdkReasons].filter((reason) => SDK_AHEAD_REASONS.has(reason) && !backendReasons.has(reason));
		console.log(`CONNECTION_REVOKED_REASONS match the backend (${backendReasons.size}${ahead.length ? `, plus ${ahead.join(', ')} ahead of it` : ''}).`);
	}
}

process.exit(failed ? 2 : 0);
