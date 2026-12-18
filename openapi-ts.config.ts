import { defineConfig } from '@hey-api/openapi-ts';

export default defineConfig({
	input: './spec/2027-01.json',
	output: {
		path: 'src/generated',
		// Node ESM needs explicit extensions in relative imports.
		module: { extension: '.js' },
	},
	plugins: [
		'@hey-api/typescript',
		{
			name: '@hey-api/sdk',
			operations: {
				strategy: 'byTags',
				methods: 'instance',
				// "Appointments" → "AppointmentService", "Staff member images" → "StaffMemberImageService"
				containerName: (tag: string) => {
					const pascal = tag
						.split(/[\s-]+/)
						.map((word) => word.charAt(0).toUpperCase() + word.slice(1))
						.join('');
					const singular = pascal.replace(/ies$/, 'y').replace(/s$/, '');
					return `${singular}Service`;
				},
				// "appointments_list" → "list", "webhookSubscriptions_create" → "create"
				methodName: (operationId: string) => {
					const idx = operationId.indexOf('_');
					return idx >= 0 ? operationId.slice(idx + 1) : operationId;
				},
			},
		},
		{
			name: '@hey-api/client-fetch',
			// Every call throws on a non-2xx status, so `data` is never undefined in the types.
			throwOnError: true,
			baseUrl: 'https://api.opencals.com/admin/2027-01',
		},
	],
});
