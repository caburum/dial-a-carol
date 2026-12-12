import fs from 'node:fs/promises';
import mapshaper from 'mapshaper';

const sources = [
	{ group: 'state', file: 'us_states.geojson', nameKey: 'STATE_NAME' }, // https://docs.mapbox.com/mapbox-gl-js/assets/us_states.geojson
	{ group: 'country', file: 'ne_10m_admin_0_countries.shp', nameKey: 'NAME' } // https://www.naturalearthdata.com/downloads/10m-cultural-vectors/ (include .prj and .dbf)
];

function getBbox(geometry) {
	let minX = Infinity;
	let minY = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;

	const rings =
		geometry.type === 'Polygon'
			? geometry.coordinates
			: geometry.type === 'MultiPolygon'
				? geometry.coordinates.flat(1)
				: [];

	for (const ring of rings) {
		for (const [x, y] of ring) {
			if (x < minX) minX = x;
			if (y < minY) minY = y;
			if (x > maxX) maxX = x;
			if (y > maxY) maxY = y;
		}
	}

	return minX === Infinity ? undefined : [minX, minY, maxX, maxY];
}

const inputCommands = sources
	.map(({ group, file, nameKey }) => {
		const cmds = [`-i ./geojson/${file}`, `-each "name = ${nameKey}"`];

		if (group === 'country') {
			cmds.push(`-filter "name !== 'United States' && name !== 'Antarctica' && name !== 'United States of America'"`);
		}

		cmds.push('-filter-fields name');
		return cmds.join(' ');
	})
	.join(' ');

// todo: use topojson and convert to geojson client-side, also will increase quality
// todo: deliver static json assets from cdn
const output = await mapshaper.applyCommands(
	`${inputCommands} -merge-layers target=* -filter-islands min-area=100km2 -simplify dp 2% keep-shapes -o precision=0.01 format=geojson output.geojson`
);

const simplified = JSON.parse(output['output.geojson'].toString('utf8'));

const boundaries = simplified.features
	.filter((f) => f.geometry)
	.map((feature, i) => ({
		type: 'Feature',
		id: i,
		bbox: getBbox(feature.geometry),
		properties: feature.properties,
		geometry: feature.geometry
	}));

const outJson = JSON.stringify({
	type: 'FeatureCollection',
	features: boundaries
});

await fs.writeFile('./src/lib/boundaries.geojson', outJson);
console.log(`Wrote ${boundaries.length} boundaries (${(outJson.length / 1024).toFixed(1)} KB)`);
