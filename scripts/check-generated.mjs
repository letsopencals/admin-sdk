#!/usr/bin/env node
// Regenerates src/generated from spec/ and fails when the result differs from what is committed.
import { execSync } from 'node:child_process';

const run = (command) => execSync(command, { stdio: ['ignore', 'pipe', 'inherit'] }).toString();

run('npx openapi-ts');
const changed = run('git status --porcelain -- src/generated').trim();

if (changed) {
	console.error('src/generated does not match spec/. Run `npm run generate` and commit the result:\n' + changed);
	process.exit(1);
}

console.log('src/generated matches spec/.');
