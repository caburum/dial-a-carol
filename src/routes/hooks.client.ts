import type { HandleClientError } from '@sveltejs/kit/hooks';

export const handleError: HandleClientError = async ({ error, event, kind }) => {
	console.error('handleError', error);
	fetch('/api/error', { method: 'POST', body: JSON.stringify({ error, event, kind }) });
};
