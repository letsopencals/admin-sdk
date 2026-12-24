import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { scanText, termRules } from '../scripts/denylist.mjs';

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
		['AWS account id', join('123456', '789012')],
		['email address', join('someone', '@gmail.com')],
		['email address', join('someone', '@opencals.com')],
		['Opencals credential', join('oca', '_', 'a1b2c3d4e5f6a7b8c9d0')],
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
