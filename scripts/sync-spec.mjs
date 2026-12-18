#!/usr/bin/env node
// Copies the committed admin spec from a backend checkout into spec/, then compares the backend's webhook topics with
// the SDK's hand-kept list. Regenerate afterwards with `npm run generate`.
//   npm run sync-spec -- <path to a backend checkout>
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const VERSION = '2027-01';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const backend = process.argv[2];

if (!backend) {
	console.error('usage: npm run sync-spec -- <path to a backend checkout>');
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

if (!existsSync(topicsFile)) {
	console.warn(`No topic list at ${topicsFile}; check src/webhooks/topics.ts by hand.`);
	process.exit(0);
}

// The topics apps can receive: every const above the internal access and test topics.
const backendSource = readFileSync(topicsFile, 'utf8');
const appFacing = backendSource.split(/export const ACCESS_TOPICS/)[0];
const backendTopics = new Set([...appFacing.matchAll(/'([a-z_]+\/[a-z_]+)'/g)].map((match) => match[1]));
backendTopics.add('test/ping');

const sdkSource = readFileSync(join(root, 'src/webhooks/topics.ts'), 'utf8');
const sdkList = sdkSource.split(/export type SubscribableTopic/)[0];
const sdkTopics = new Set([...sdkList.matchAll(/'([a-z_]+\/[a-z_]+)'/g)].map((match) => match[1]));

const missing = [...backendTopics].filter((topic) => !sdkTopics.has(topic));
const extra = [...sdkTopics].filter((topic) => !backendTopics.has(topic));

if (missing.length || extra.length) {
	console.error('src/webhooks/topics.ts is out of date with the backend:');
	if (missing.length) console.error(`  missing: ${missing.join(', ')}`);
	if (extra.length) console.error(`  not in the backend: ${extra.join(', ')}`);
	process.exit(2);
}

console.log(`Webhook topics match the backend (${sdkTopics.size}).`);
