import { parse } from 'web-csv-toolbox';
import { CSV_SOURCE_URL } from '$env/static/private';

export const getCalls = async () => {
	const res = await fetch(CSV_SOURCE_URL);

	const csv = await res.text();

	const data = await Array.fromAsync(parse(csv));

	return data;
};
