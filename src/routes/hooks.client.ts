import type { HandleClientError } from '@sveltejs/kit/hooks';

export const handleError: HandleClientError = async ({ error, event, kind }) => {
	console.error('handleClientError', error);
	fetch('/api/error', {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json'
		},
		body: JSON.stringify({ source: 'client', error, event, kind })
	});
};
