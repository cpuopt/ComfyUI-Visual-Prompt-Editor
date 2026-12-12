"""Run with system Python + Playwright while chat_smoke_server and Vite are running."""
import os
from pathlib import Path
import io
import json
from urllib.parse import urlsplit
from PIL import Image
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
out = root / 'design-demos/ai-chat/screenshots/production-integration'
out.mkdir(parents=True, exist_ok=True)
errors = []
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'), headless=True)
    context = browser.new_context(viewport={'width': 1440, 'height': 1000}, permissions=['clipboard-read','clipboard-write'])
    def route_request(route):
        url = urlsplit(route.request.url)
        route.continue_(url='http://127.0.0.1:5188' + url.path + ('?' + url.query if url.query else ''))
    context.route('**/api/v1/vpe/**', route_request)
    page = context.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto('http://127.0.0.1:5178/tests/chat-harness.html')
    page.get_by_role('button', name='对话', exact=True).click()
    page.locator('.vpe-chat').get_by_role('button',name='新建对话',exact=True).click()
    page.wait_for_function("document.querySelectorAll('.vpe-chat [data-slot=message]').length===0")
    field = page.get_by_role('textbox', name='发送消息，与 AI 继续讨论…')
    field.fill('请看图片，开始一段对话。')
    image = io.BytesIO(); Image.new('RGB', (64, 64), '#50788f').save(image, format='PNG')
    page.locator('.vpe-chat input[type=file]').set_input_files({'name':'test.png','mimeType':'image/png','buffer':image.getvalue()})
    page.get_by_role('button',name='发送消息',exact=True).click()
    page.get_by_role('button',name='停止生成',exact=True).wait_for()
    page.get_by_text('保留上下文',exact=False).first.wait_for()
    page.get_by_role('button',name='停止生成',exact=True).wait_for(state='hidden')
    assert page.locator('.vpe-chat [data-slot=message]').count() >= 2
    page.get_by_role('button',name='对话设置',exact=True).click()
    page.get_by_role('dialog').get_by_role('spinbutton').fill('1000')
    page.get_by_role('dialog').get_by_role('button',name='保存',exact=True).click()
    page.get_by_role('dialog').wait_for(state='hidden')
    page.get_by_role('button',name='上下文用量 32.0%',exact=True).wait_for()
    page.get_by_role('button',name='上下文用量 32.0%',exact=True).click()
    page.screenshot(path=str(out/'usage-complete.png'),full_page=True)
    page.mouse.move(5,5)
    page.locator('.vpe-chat button').filter(has_text='设为检查点').last.click()
    field.fill('继续讨论，保留前文。')
    page.get_by_role('button',name='发送消息',exact=True).click()
    page.get_by_role('button',name='停止生成',exact=True).wait_for()
    page.get_by_role('button',name='停止生成',exact=True).wait_for(state='hidden')
    assert page.locator('.vpe-chat [data-slot=message]').count() >= 4
    page.screenshot(path=str(out/'conversation.png'),full_page=True)
    page.locator('[data-slot=message-scroller-viewport]').hover()
    page.mouse.wheel(0,-5000)
    page.wait_for_timeout(300)
    page.get_by_role('button',name='回到这里',exact=True).first.click()
    page.screenshot(path=str(out/'restore-dialog.png'),full_page=True)
    page.get_by_role('button',name='确定',exact=True).click()
    page.wait_for_function("document.querySelectorAll('.vpe-chat [data-slot=message]').length===2")
    page.reload()
    field = page.get_by_role('textbox', name='发送消息，与 AI 继续讨论…')
    field.wait_for()
    page.wait_for_function("document.querySelectorAll('.vpe-chat [data-slot=message]').length===2")
    assert page.locator('.vpe-chat img').count() >= 1
    page.get_by_role('button',name='复制',exact=True).first.click()
    page.get_by_role('button',name='编辑并重发',exact=True).first.click()
    dialog = page.get_by_role('dialog')
    dialog.get_by_role('textbox').fill('修改后的问题')
    dialog.get_by_role('button',name='编辑并重发',exact=True).click()
    page.get_by_role('button',name='确定',exact=True).click()
    page.get_by_role('button',name='停止生成',exact=True).wait_for()
    page.get_by_role('button',name='停止生成',exact=True).wait_for(state='hidden')
    page.wait_for_function("document.querySelectorAll('.vpe-chat [data-slot=message]').length===2")
    field.fill('long-running');page.get_by_role('button',name='发送消息',exact=True).click()
    page.get_by_role('button',name='停止生成',exact=True).click()
    page.get_by_text('已中断',exact=False).first.wait_for()
    page.get_by_role('button',name='历史对话',exact=True).first.click()
    page.screenshot(path=str(out/'history.png'),full_page=True)
    page.get_by_role('button',name='关闭',exact=True).first.click()
    second = context.new_page();second.on('pageerror',lambda e:errors.append(str(e)))
    second.goto('http://127.0.0.1:5178/tests/chat-harness.html')
    second.wait_for_function("document.querySelectorAll('.vpe-chat [data-slot=message]').length>=4")
    assert second.get_by_text('修改后的问题',exact=True).count()==1
    second.close()
    page.get_by_role('button',name='上下文用量',exact=False).first.click()
    page.screenshot(path=str(out/'usage.png'),full_page=True)
    page.keyboard.press('Escape')
    assert not errors,errors
    (out/'verification.json').write_text(json.dumps({'page_errors':errors,'checks':['real HTTP multimodal stream','multi-turn history','checkpoint truncation','image persistence','reload','copy','edit resubmit','stop','cross-window shared history','usage popup']},ensure_ascii=False,indent=2),encoding='utf-8')
    print('Browser smoke passed; screenshots:',out)
    browser.close()
