import asyncio
from fastapi import Depends, FastAPI, HTTPException, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from typing import Set
from os import environ

app = FastAPI()
bearer_scheme = HTTPBearer(auto_error=True)

app.add_middleware(
	CORSMiddleware,
	allow_origins=(
		"http://localhost:4173",
		"http://localhost:5173",
		"https://dial-a-carol.caburum.is-a.dev",
	),
	allow_credentials=True,
	allow_methods=["GET", "POST"],
	allow_headers=["*"],
)

async def verify_auth(request: Request):
	credentials: HTTPAuthorizationCredentials | None = await bearer_scheme(request)

	if credentials.credentials != environ["API_KEY"]:
		raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED)

subscribers: Set[asyncio.Queue] = set()

@app.post("/call-webhook", dependencies=[Depends(verify_auth)])
async def receive_webhook(request: Request):
	"""Receives an incoming webhook and broadcasts it to all connected SSE clients."""

	try:
		text = (await request.body()).decode("utf-8")
	except:
		raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST)
	
	id = request.query_params.get("id", "")
	if id: text = text + f",{id}"

	for queue in list(subscribers):
		await queue.put((text, id))

	return Response(status_code=status.HTTP_202_ACCEPTED)

async def event_stream(request: Request, queue: asyncio.Queue):
	try:
		while True:
			if await request.is_disconnected(): break

			try:
				# Wait up to 15s for a webhook; send a heartbeat comment if idle
				data, id = await asyncio.wait_for(queue.get(), timeout=15.0)
				yield f"id: {id}\ndata: {data}\n\n"
			except asyncio.TimeoutError:
				# Keeps the HTTP connection alive through proxies/tunnels
				yield ": keep-alive\n\n"
	except asyncio.CancelledError:
		pass
	finally:
		subscribers.discard(queue)

@app.get("/call-stream")
async def sse_endpoint(request: Request):
	"""Client connects here to listen for real-time webhook events."""

	if request.query_params.get("key") != environ["CLIENT_KEY"]:
		raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED)

	queue = asyncio.Queue()
	subscribers.add(queue)
	return StreamingResponse(
		event_stream(request, queue),
		media_type="text/event-stream",
		headers={
			"Cache-Control": "no-cache",
			"Connection": "keep-alive",
			"X-Accel-Buffering": "no",
		},
	)
