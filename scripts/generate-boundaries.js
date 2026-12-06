import fs from 'node:fs/promises';
import mapshaper from 'mapshaper';

const sources = [
	{ group: 'state', file: 'us_states.geojson', nameKey: 'STATE_NAME' }, // https://docs.mapbox.com/mapbox-gl-js/assets/us_states.geojson
	{ group: 'country', file: 'world.geojson', nameKey: 'NAME' } // https://exploratory.io/map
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

const rawFeatures = [];

for (const { file, nameKey } of sources) {
	const data = JSON.parse(await fs.readFile(`./geojson/${file}`, 'utf8'));

	for (const feature of data.features) {
		const name = feature.properties?.[nameKey];
		if (name === 'United States') continue;

		rawFeatures.push({
			type: 'Feature',
			geometry: feature.geometry,
			properties: { name }
		});
	}
}

const output = await mapshaper.applyCommands(
	'-i input.geojson -simplify 66% keep-shapes -o precision=0.001 format=geojson output.geojson',
	{
		'input.geojson': JSON.stringify({
			type: 'FeatureCollection',
			features: rawFeatures
		})
	}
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
