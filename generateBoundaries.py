import json

def get_bbox(geometry):
	if geometry['type'] == 'Polygon':
		coords = [pt for ring in geometry['coordinates'] for pt in ring]
	elif geometry['type'] == 'MultiPolygon':
		coords = [pt for poly in geometry['coordinates'] for ring in poly for pt in ring]
	else:
		return None

	xs = [pt[0] for pt in coords]
	ys = [pt[1] for pt in coords]
	return [min(xs), min(ys), max(xs), max(ys)]

boundaries = []

sources = [
	('state', 'us_states.geojson', 'STATE_NAME'), # https://docs.mapbox.com/mapbox-gl-js/assets/us_states.geojson
	('country', 'world.geojson', 'NAME') # https://exploratory.io/map
]

i = 0

for group, file, name_key in sources:
	with open(f'./geojson/{file}') as f:
		data = json.load(f)

	for feature in data['features']:
		name = feature['properties'].get(name_key)
		if name == 'United States':
			continue
		boundaries.append({
			'type': 'Feature',
			'geometry': feature['geometry'],
			'bbox': get_bbox(feature['geometry']),
			'properties': {
				'name': name
			},
			'id': i
		})
		i += 1

with open('./static/boundaries.geojson', 'w') as f:
	json.dump({
		'type': 'FeatureCollection',
		'features': boundaries
	}, f)