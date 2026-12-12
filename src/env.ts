import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
	ISR_SECRET: { static: true },
	PUBLIC_MAPBOX_ACCESS_TOKEN: { public: true, static: true },
	EDGE_CONFIG: { static: true },
	MONGO_URL: { static: true },
	CSV_SOURCE_URL: { static: true }
});
