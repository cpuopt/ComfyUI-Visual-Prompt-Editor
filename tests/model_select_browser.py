"""Opt-in regression test against the actual SettingsDrawer and ChatPanel Vue components."""
import copy
import json
import sys
import os
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root))
from backend.storage import DEFAULT_CONFIG

cfg=copy.deepcopy(DEFAULT_CONFIG)
cfg['llm'].update(model='test-text-a',vision_model='test-vision-a')
models=['test-text-a','test-text-b','test-vision-a','model:custom-id']
item={'id':'selection-test','title':'','revision':0,'updated_at':1,'messages':[],
      'draft':'','draft_images':[],'model':'','system_prompt':''}
patches=[]
saved_keys={}
model_requests=[]
out=root/'design-demos/ai-chat/screenshots/model-select-fix'
out.mkdir(parents=True,exist_ok=True)

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),headless=True)
    page=browser.new_page(viewport={'width':1440,'height':1000})
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    def route(request):
        path=urlsplit(request.request.url).path
        method=request.request.method
        if path.endswith('/config'):
            if method=='POST':
                cfg['llm'].update(request.request.post_data_json['llm'])
                saved_keys.update(request.request.post_data_json.get('secrets',{}).get('provider_keys',{}))
                for entry in cfg['llm']['providers']:
                    if entry['id'] in saved_keys:
                        entry['key_masked']='tes****key'
            value=cfg
        elif path.endswith('/llm/models'):
            model_requests.append((request.request.post_data_json,copy.deepcopy(cfg['llm'].get('providers',[]))))
            value={'models':models,'efforts':{'test-text-b':['low','high'],'test-vision-a':[]}}
            if any(row.get('type')=='agy' and row['id']==request.request.post_data_json['provider_id']
                   for row in cfg['llm'].get('providers',[])):
                value={'models':['acp-example'],'efforts':{'acp-example':['Low','Extra']},'images':True}
            if any(row.get('type')=='codex' and row['id']==request.request.post_data_json['provider_id']
                   for row in cfg['llm'].get('providers',[])):
                value={'models':['codex-example'],'efforts':{'codex-example':['low','ultra','persistent']},
                       'vision_models':['codex-example'],'auth':'chatgpt','version':'0.177.1'}
        elif path.endswith('/chat'):
            value=[] if method=='GET' else item
        else:
            if method=='PATCH':
                patch=request.request.post_data_json
                patches.append(patch)
                if 'reasoning_effort' in patch:
                    item.setdefault('efforts',{})[patch['model_ref']]=patch['reasoning_effort']
                for key in ('model','draft','system_prompt','title'):
                    if key in patch:item[key]=patch[key]
                item['revision']+=1
            value=item
        request.fulfill(json={'ok':True,'data':value})
    page.route('**/api/v1/vpe/**',route)
    page.goto('http://127.0.0.1:5178/tests/model-select-harness.html')
    page.get_by_role('button',name='获取可用模型',exact=True).click()
    page.get_by_role('checkbox',name='test-text-b').check()
    text=page.get_by_role('combobox',name='默认文本模型')
    vision=page.get_by_role('combobox',name='LLM 视觉模型')
    def open_with_release(trigger):
        trigger.hover();page.mouse.down();page.mouse.up()
        expect(page.get_by_role('listbox')).to_be_visible()
        page.wait_for_timeout(180)
        expect(page.get_by_role('listbox')).to_be_visible()
    open_with_release(text)
    page.get_by_role('option',name='test-text-b',exact=True).click()
    expect(text).to_contain_text('test-text-b')
    open_with_release(vision)
    page.get_by_role('option',name='test-vision-a',exact=True).click()
    expect(vision).to_contain_text('test-vision-a')
    # Fetching again and unrelated renders must not reset the chosen input.
    page.get_by_role('button',name='获取可用模型',exact=True).click()
    expect(text).to_contain_text('test-text-b')
    page.get_by_role('button',name='添加提供商').click()
    page.get_by_placeholder('提供商名称（可选）').fill('Second')
    url=page.get_by_placeholder('https://…/v1')
    url.fill('https://second.invalid/v1')
    key=page.locator('input[type=password]:visible')
    key.fill('test-second-key')
    url.fill('https://second.invalid/v2')
    expect(key).to_have_value('test-second-key')
    page.get_by_role('button',name='获取可用模型').click()
    page.get_by_role('checkbox',name='test-text-b').check()
    body, saved=model_requests[-1]
    assert body['base_url']==saved[1]['base_url']=='https://second.invalid/v2'
    assert saved_keys[body['provider_id']]=='test-second-key' and 'api_key' not in body
    page.wait_for_timeout(600)
    page.reload()
    chat=page.locator('.vpe-chat').get_by_role('combobox',name='模型',exact=True)
    open_with_release(chat)
    popup=page.get_by_role('listbox')
    expect(popup.get_by_role('option',name='test-text-b')).to_have_count(2)
    expect(popup.get_by_role('option',name='model:custom-id')).to_have_count(0)
    popup.get_by_role('option',name='test-text-b').last.click()
    expect(chat).to_contain_text('Second')
    assert item['model']=='@'+cfg['llm']['providers'][1]['id']+':test-text-b'
    effort=page.get_by_role('combobox',name='推理强度')
    page.locator('.vpe-chat textarea').first.focus()
    open_with_release(effort)
    expect(popup.get_by_role('option')).to_have_count(3)
    expect(popup).to_have_class(__import__('re').compile(r'\bdark\b'))
    page.keyboard.press('Escape')
    expect(popup).to_have_count(0)
    expect(effort).to_be_focused()
    open_with_release(effort)
    popup.get_by_role('option', name='high', exact=True).click()
    expect(effort).to_contain_text('high')
    expect(chat).to_be_enabled()
    assert item['efforts'][item['model']]=='high'
    open_with_release(chat)
    expect(popup).to_have_class(__import__('re').compile(r'\bdark\b'))
    dark_color=popup.evaluate('(el)=>getComputedStyle(el).backgroundColor')
    assert dark_color not in ('transparent','rgba(0, 0, 0, 0)')
    page.screenshot(path=str(out/'dark-model-menu.png'),full_page=True)
    page.get_by_role('option',name='test-vision-a',exact=True).click()
    expect(chat).to_contain_text('test-vision-a')
    expect(effort).to_be_disabled()
    assert any(patch.get('model')=='test-vision-a' for patch in patches)
    open_with_release(chat)
    page.get_by_role('option',name='自动（使用已配置模型）',exact=True).click()
    expect(chat).to_contain_text('自动（使用已配置模型）')
    page.locator('#theme-toggle').click()
    open_with_release(chat)
    popup=page.get_by_role('listbox')
    assert 'dark' not in (popup.get_attribute('class') or '').split()
    light_color=popup.evaluate('(el)=>getComputedStyle(el).backgroundColor')
    assert light_color!=dark_color
    page.screenshot(path=str(out/'light-model-menu.png'),full_page=True)
    page.keyboard.press('Escape')
    expect(page.get_by_role('listbox')).to_have_count(0)
    assert page.locator('.vpe-chat').is_visible()
    provider=page.get_by_role('combobox',name='提供商',exact=True)
    open_with_release(provider)
    popup.get_by_role('option', name='Second (1)', exact=True).click()
    expect(key).to_have_value('')
    url.fill('https://changed.invalid/v1')
    expect(page.get_by_text('tes****key', exact=False)).to_be_visible()
    page.get_by_role('button',name='获取可用模型').click()
    expect(page.get_by_role('checkbox',name='test-vision-a')).to_be_visible()
    assert model_requests[-1][1][1]['base_url']=='https://changed.invalid/v1'
    page.get_by_role('button',name='删除提供商').click()
    page.get_by_role('button',name='确定',exact=True).click()
    page.wait_for_timeout(600)
    assert len(cfg['llm']['providers'])==1
    page.get_by_role('button',name='添加提供商').click()
    open_with_release(page.get_by_role('combobox',name='接入类型'))
    popup.get_by_role('option', name='Antigravity CLI (agy)').click()
    expect(key).to_have_count(0)
    expect(url).to_have_count(0)
    page.get_by_role('button',name='检测并获取模型').click()
    expect(page.get_by_text('ACP 已连接',exact=False)).to_be_visible()
    page.get_by_role('checkbox',name='acp-example').check()
    assert set(model_requests[-1][0])=={'provider_id'}
    page.wait_for_timeout(600)
    page.reload()
    open_with_release(chat)
    popup.get_by_role('option',name='acp-example').click()
    expect(chat).to_contain_text('Antigravity')
    open_with_release(effort)
    popup.get_by_role('option',name='Extra').click()
    expect(effort).to_contain_text('Extra')
    page.get_by_role('button',name='添加提供商').click()
    open_with_release(page.get_by_role('combobox',name='接入类型'))
    popup.get_by_role('option',name='Codex CLI (codex)').click()
    expect(key).to_have_count(0)
    expect(url).to_have_count(0)
    page.get_by_role('button',name='检测并获取模型').click()
    expect(page.get_by_text('ChatGPT · Codex 已登录',exact=False)).to_be_visible()
    page.get_by_role('checkbox',name='codex-example').check()
    assert set(model_requests[-1][0])=={'provider_id'}
    page.wait_for_timeout(600)
    page.reload()
    open_with_release(chat)
    popup.get_by_role('option',name='codex-example').click()
    expect(chat).to_contain_text('Codex')
    open_with_release(effort)
    popup.get_by_role('option',name='persistent').click()
    expect(effort).to_contain_text('persistent')
    assert not errors,errors
    (out/'verification.json').write_text(json.dumps({'page_errors':errors,'checks':['text and vision defaults','same model on two providers','reasoning levels','refetch retains selection','chat menu stays open after mouse release','chat model persists','auto model reset','dark popup theme','light popup theme','Escape only dismisses menu']},ensure_ascii=False,indent=2),encoding='utf-8')
    print('Model select regression passed')
    browser.close()
