import type { PageServerLoad } from './$types';
// import { db, type Call } from '#lib/db.server.ts';
import { ISR_SECRET } from '$app/env/private';
import { getCalls } from '#lib/spreadsheet.ts';
import type { Config } from '@sveltejs/adapter-vercel';

const CACHE_SECONDS = 120;

export const load = (async ({ setHeaders }) => {
	// const collection = db.collection<Call>('calls');
	// const calls = await collection.find().toArray();

	try {
		const calls = await getCalls();

		let seed = 42;
		let state = seed % 2147483647; // Use a large prime number for the modulus
		if (state <= 0) state += 2147483646;
		function random() {
			// LCG algorithm
			state = (state * 16807) % 2147483647;
			return state / 2147483647;
		}

		const buffer = new Float32Array(calls.length * 2);
		let offset = 0;

		for (let i = 0; i < calls.length; i++) {
			const raw = calls[i].coords;
			if (!raw) continue;

			const comma = raw.indexOf(',');
			if (comma === -1) continue;

			const lat = Number(raw.slice(0, comma));
			const lng = Number(raw.slice(comma + 1));
			if (Number.isNaN(lat) || Number.isNaN(lng)) continue;

			buffer[offset++] = lng + (random() - 0.5) * 0.01;
			buffer[offset++] = lat + (random() - 0.5) * 0.01;
		}

		return {
			coords: buffer.slice(0, offset),
			count: calls.length
		};
	} catch (e) {
		console.error('Error loading calls:', e);
		return {
			coords: new Float32Array(0),
			count: 0
		};
	}
}) satisfies PageServerLoad;

// todo: separate data stream into client +page.ts and ISR(?) api/+server.ts,
// then prerender this page and have client stream the calls in.
// ISR only does stale-while-revalidate so background refreshing may serve stale data
export const config: Config = {
	isr: {
		expiration: CACHE_SECONDS,
		bypassToken: ISR_SECRET,
		allowQuery: []
	}
};
