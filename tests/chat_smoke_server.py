"""Opt-in local HTTP smoke harness. Never reads or changes the user's model credentials."""
import asyncio
import json
import sys
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from aiohttp import web
from backend.chat_store import ChatStore, ChatError
from backend.chat_service import ChatService
from backend.chat_routes import register_chat_routes
from backend.storage import ConfigStore
from backend.asset_service import AssetService

data_dir = Path(sys.argv[1])
config = ConfigStore(data_dir)
config.update({"llm": {"base_url": "http://127.0.0.1:5188/upstream", "model": "smoke-text", "vision_model": "smoke-vision"}})
store = ChatStore(data_dir)
service = ChatService(config, AssetService(data_dir), store)

@web.middleware
async def cors(request, handler):
    if request.method == 'OPTIONS':
        return web.Response(headers={"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*"})
    response = await handler(request)
    response.headers["Access-Control-Allow-Origin"] = "*"
    return response

app = web.Application(middlewares=[cors])
routes = web.RouteTableDef()
def wrap(name, fn):
    async def handle(request):
        try:
            return await fn(request, "smoke")
        except ChatError as exc:
            return web.json_response({"ok": False, "code": exc.code, "message": exc.message}, status=exc.status)
    return handle
register_chat_routes(routes, SimpleNamespace(chat_store=store, chat_service=service), wrap, web)
app.add_routes(routes)

async def get_config(request):
    return web.json_response({"ok": True, "data": config.get_public_config()})

async def post_config(request):
    return web.json_response({"ok": True, "data": config.update(await request.json())})

async def upstream(request):
    payload = await request.json()
    # Must set CORS before StreamResponse.prepare.
    response = web.StreamResponse(headers={"Content-Type": "text/event-stream", "Access-Control-Allow-Origin": "*"})
    await response.prepare(request)
    async def event(value):
        await response.write(("data: " + json.dumps(value, ensure_ascii=False) + "\n\n").encode())
    await event({"choices": [{"delta": {"reasoning_content": "已收到多轮历史与图片，正在组织回复。"}}]})
    await asyncio.sleep(0.15)
    text = "收到。这是通过真实 HTTP 流返回的测试回复。\n\n**保留上下文**，支持后续讨论。\n\n```text\nexample output\n```"
    if payload['messages'][-1].get('content') == 'long-running':
        text *= 50
    try:
        for i in range(0, len(text), 6):
            await event({"choices": [{"delta": {"content": text[i:i+6]}}]})
            await asyncio.sleep(0.025)
        await event({"choices": [{"delta": {}, "finish_reason": "stop"}]})
        await event({"choices": [], "usage": {"prompt_tokens": 240, "completion_tokens": 80, "total_tokens": 320,
                                              "completion_tokens_details": {"reasoning_tokens": 20}}})
        await response.write(b'data: [DONE]\n\n')
    except ConnectionError:
        pass
    return response

app.router.add_get('/api/v1/vpe/config', get_config)
app.router.add_post('/api/v1/vpe/config', post_config)
app.router.add_post('/upstream/chat/completions', upstream)
# Prepare SSE CORS before the registered handler starts sending headers.
async def prepare(request, response):
    response.headers['Access-Control-Allow-Origin'] = '*'
app.on_response_prepare.append(prepare)
web.run_app(app, host='127.0.0.1', port=5188, print=None)
