"""Opt-in paid provider probe using existing config, with disposable history and no secret output."""
import asyncio
import io
import json
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from PIL import Image
from backend.chat_store import ChatStore
from backend.chat_service import ChatService
from backend.storage import ConfigStore
from backend.asset_service import AssetService

async def main():
    config = ConfigStore(Path(sys.argv[1]))
    with tempfile.TemporaryDirectory(prefix='vpe-chat-live-') as directory:
        store = ChatStore(Path(directory))
        service = ChatService(config, AssetService(Path(directory)), store)
        conversation = store.create()
        async def generate(text):
            nonlocal conversation
            run = service.begin(conversation['id'], {'revision':conversation['revision'],'text':text})
            try:
                while True:
                    event = await asyncio.wait_for(run.queue.get(), 60)
                    if event is None:
                        break
                    if event['type']=='done':
                        conversation=event['conversation']
            finally:
                await service.stop(conversation['id'])
            reply=conversation['messages'][-1]
            return {'status':reply['status'],'output_characters':len(reply['text']),
                    'usage_returned':reply.get('usage') is not None,'reasoning_returned':bool(reply.get('reasoning')),
                    'error_code':reply.get('error',{}).get('code'), 'error_message':reply.get('error',{}).get('message')}
        results={'text':await generate('Reply with exactly OK.')}
        if results['text']['status']=='complete':
            data=io.BytesIO();Image.new('RGB',(32,32),'blue').save(data,format='PNG')
            conversation=store.add_image(conversation['id'],conversation['revision'],data.getvalue(),'blue-test.png')
            results['multiturn_image']=await generate('Name the predominant color in this test image using one word.')
        print(json.dumps(results),flush=True)

asyncio.run(main())
