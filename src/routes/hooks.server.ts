import type { HandleServerError } from '@sveltejs/kit/hooks';

export const handleError: HandleServerError = async ({ error, event, kind }) => {
	console.error('handleServerError', error);
	fetch('/api/error', {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json'
		},
		body: JSON.stringify({ source: 'server', error, event, kind })
	});
};
