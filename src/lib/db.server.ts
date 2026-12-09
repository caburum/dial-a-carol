import { MongoClient, type Db, type WithId } from 'mongodb';
import { building } from '$app/environment';
import { MONGO_URL } from '$env/static/private';
import type { GeocodeData } from './geocoding.server';

let client: MongoClient;
let db: Db;

if (!building) {
	client = new MongoClient(MONGO_URL);
	client.connect();
	db = client.db('dial-a-carol');
}

export { db };

export const logCall = async (countryCode: number, phone: string, data: GeocodeData) => {
	const collection = db.collection<Call>('calls');

	const res = await collection.insertOne({
		countryCode,
		phone,
		lat: Number(data.lat),
		lon: Number(data.lon),
		name: data.display_name
	});

	return res.acknowledged;
};

export interface Call {
	countryCode: number;
	phone: string;
	lat: number;
	lon: number;
	name: string;
}

export type CallDoc = WithId<Call>;
