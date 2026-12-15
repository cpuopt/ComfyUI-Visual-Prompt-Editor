"""Opt-in browser regression: run Vite on 5178, then execute this file."""
import asyncio
import copy
import sys
import os
from pathlib import Path
from urllib.parse import urlsplit
from playwright.async_api import async_playwright, expect

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.storage import DEFAULT_CONFIG


async def main():
    cfg = copy.deepcopy(DEFAULT_CONFIG)
    patches, errors = [], []

    def merge(target, patch):
        for key, value in patch.items():
            if isinstance(value, dict):
                merge(target.setdefault(key, {}), value)
            else:
                target[key] = value

    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'))
        page = await browser.new_page(viewport={'width': 1600, 'height': 1100})
        page.on('pageerror', lambda e: errors.append(e.stack))

        async def route(r):
            path = urlsplit(r.request.url).path
            if path.endswith('/config'):
                if r.request.method == 'POST':
                    patch = r.request.post_data_json
                    patches.append(patch)
                    await asyncio.sleep(.6)  # Exercise edits during an in-flight save.
                    merge(cfg, patch)
                value = copy.deepcopy(cfg)
            elif path.endswith('/favorites'):
                value = {'items': []}
            elif path.endswith('/llm/models'):
                value = {'models': ['saved-on-collapse', 'another-model']}
            else:
                value = []
            await r.fulfill(json={'ok': True, 'data': value})

        await page.route('**/api/v1/vpe/**', route)
        await page.goto('http://127.0.0.1:5178/tests/settings-harness.html')
        content = page.locator('.cm-content')
        await expect(content).to_be_visible()
        prompt = 'railroad crossing, railroad tracks, utility pole,'
        tag = 'railroad tracks'
        start = prompt.index(tag)
        end = start + len(tag)
        await content.focus()
        await page.keyboard.press('Control+a')
        await page.keyboard.insert_text(prompt)
        await expect(content.locator('.cm-line')).to_have_text(prompt)
        for pos in [*range(start, end + 1), end + 1, len(prompt), start - 1, start]:
            point = await content.locator('.cm-line').evaluate("""(line, pos) => {
                const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
                while (walker.nextNode()) {
                    const node = walker.currentNode
                    if (pos > node.length) { pos -= node.length; continue }
                    const range = document.createRange()
                    range.setStart(node, pos)
                    range.collapse(true)
                    const rect = range.getBoundingClientRect()
                    return [rect.left, rect.top + rect.height / 2]
                }
            }""", pos)
            await page.mouse.click(*point)
            active = await content.locator('.vpe-cm-active-inline').all_text_contents()
            assert active == ([tag] if start <= pos <= end else []), (pos, active)
        await page.keyboard.type('x')
        await expect(content.locator('.cm-line')).to_have_text(prompt[:start] + 'x' + prompt[start:])
        await page.reload()
        await expect(content).to_be_visible()
        # Probe different fractions of a glyph, from outside and while switching tags.
        failed = []
        points = {}
        for text in ['landscape', 'blue_sky', 'mountain']:
            for fraction in [.25, .75]:
                await page.mouse.click(12, 12)
                point = await content.evaluate("""(el, [text, fraction]) => {
                    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
                    while (walker.nextNode()) {
                        const node = walker.currentNode, index = node.data.indexOf(text)
                        if (index < 0) continue
                        const r = document.createRange()
                        r.setStart(node, index + 2)
                        r.setEnd(node, index + 3)
                        const rect = r.getBoundingClientRect()
                        return [rect.left + rect.width * fraction, rect.top + rect.height / 2]
                    }
                }""", [text, fraction])
                points[text] = point
                await page.mouse.click(*point)
                active = await page.locator('.vpe-cm-active-inline').all_text_contents()
                if text not in active or not await content.evaluate('el => el === document.activeElement'):
                    failed.append((text, fraction, active))
        assert not failed, failed
        for text in ['landscape', 'blue_sky', 'mountain']:
            await page.mouse.click(*points[text])
            await expect(page.locator('.vpe-cm-active-inline')).to_have_text(text)
        await page.mouse.move(*points['landscape'])
        await page.mouse.down()
        await page.mouse.move(*points['mountain'], steps=8)
        await page.mouse.up()
        assert 'blue_sky' in await page.evaluate('window.getSelection().toString()')
        await page.mouse.click(12, 12)
        await page.mouse.move(*points['landscape'])
        await page.mouse.wheel(0, 50)
        await expect(page.locator('[data-vpe-focused]')).to_have_attribute('data-vpe-focused', 'false')
        await page.get_by_role('button', name='插件设置', exact=True).click()
        await expect(page.get_by_role('button', name='保存设置', exact=True)).to_have_count(0)
        await expect(page.get_by_role('button', name='收起设置', exact=True).locator('svg')).to_have_class(__import__('re').compile('panel-right-close'))
        await page.get_by_role('tab', name='LLM接入', exact=True).click()
        model = page.get_by_placeholder('提供商名称（可选）')
        await model.fill('first-model')
        await page.wait_for_timeout(450)
        await model.fill('latest-model')
        await page.wait_for_timeout(1500)
        await expect(model).to_have_value('latest-model')
        assert cfg['llm']['providers'][0]['name'] == 'latest-model'
        assert 2 <= len(patches) <= 3, len(patches)
        await model.fill('saved-on-collapse')
        await page.get_by_role('button', name='收起设置', exact=True).click()
        await page.wait_for_timeout(800)
        assert cfg['llm']['providers'][0]['name'] == 'saved-on-collapse'
        cfg['llm']['providers'].append({'id':'other', 'name':'Other', 'base_url':'https://other.invalid',
                                        'models':['gpt-4o-mini'], 'efforts':{'gpt-4o-mini':['medium','high']}})
        await page.reload()
        await page.get_by_title('显示/隐藏 AI 辅助栏', exact=True).click()
        choices = page.get_by_role('combobox', name='模型', exact=True)
        await choices.click()
        await page.get_by_role('option', name='gpt-4o-mini', exact=True).last.click()
        await expect(choices).to_contain_text('Other')
        effort = page.get_by_role('combobox', name='推理强度')
        async def open_select(trigger):
            await trigger.hover()
            await page.mouse.down()
            await page.mouse.up()
            popup = page.get_by_role('listbox')
            await expect(popup).to_be_visible()
            await page.wait_for_timeout(240)
            await expect(popup).to_be_visible()
            await expect(page.locator('[data-vpe-focused]')).to_have_attribute('data-vpe-focused', 'true')
            return popup
        popup = await open_select(effort)
        await expect(popup.get_by_role('option')).to_have_count(3)
        await popup.get_by_role('option', name='medium', exact=True).click()
        await page.get_by_role('button', name='反推', exact=True).click()
        await expect(choices).to_contain_text('saved-on-collapse')
        await expect(effort).to_contain_text('默认强度')
        await open_select(effort)
        await popup.get_by_role('option', name='low', exact=True).click()
        await expect(effort).to_contain_text('low')
        await page.get_by_role('button', name='修改', exact=True).click()
        await expect(choices).to_contain_text('Other')
        await expect(effort).to_contain_text('medium')
        await page.get_by_title('显示/隐藏 AI 辅助栏', exact=True).click()
        await page.get_by_role('button', name='插件设置', exact=True).click()
        await page.get_by_role('tab', name='LLM接入', exact=True).click()
        await expect(model).to_have_value('saved-on-collapse')
        await page.get_by_role('button', name='获取可用模型', exact=True).click()
        await page.get_by_role('combobox', name='默认文本模型').click()
        await expect(page.get_by_role('listbox')).to_be_visible()
        await expect(page.locator('[data-vpe-focused]')).to_have_attribute('data-vpe-focused', 'true')
        await page.keyboard.press('Escape')
        await expect(page.get_by_role('listbox')).to_have_count(0)
        await expect(model).to_be_visible()
        for tab, label in [('翻译','翻译模式'), ('预设','预设模式'), ('LLM接入','提供商')]:
            await page.get_by_role('tab', name=tab, exact=True).click()
            if tab == '预设':
                panel = page.get_by_role('tabpanel')
                await expect(panel.get_by_text('基础功能系统提示词')).to_have_count(0)
                add = panel.get_by_role('button', name='新增预设')
                await add.click()
                system = panel.get_by_label('系统提示词')
                long_prompt = 'long line\n' * 80
                await system.fill(long_prompt)
                await expect(system).to_have_css('overflow-y', 'hidden')
                assert await system.evaluate('(el) => el.clientHeight > 1000')
                await add.click()
                await expect(system).to_have_count(2)
                await system.first.fill('second')
                await panel.get_by_label('用户提示词').first.fill('test {prompt}')
                await panel.get_by_role('button', name='收起', exact=True).last.click()
                await expect(system).to_have_value('second')
                await page.wait_for_timeout(1800)
                saved = cfg['llm']['custom_presets']
                assert [p['system_prompt'] for p in saved] == ['second', long_prompt]
                assert saved[0]['instruction'] == 'test {prompt}'
                assert 'system_prompts' not in patches[-1]['llm']
                assert 'user_prompts' not in patches[-1]['llm']
            trigger = page.get_by_role('combobox', name=label)
            await open_select(trigger)
            await page.keyboard.press('Escape')
            await expect(popup).to_have_count(0)
            await expect(trigger).to_be_focused()
            await trigger.press('Enter')
            await expect(popup).to_be_visible()
            await page.keyboard.press('ArrowDown')
            await page.keyboard.press('Enter')
            await expect(popup).to_have_count(0)
            await expect(trigger).to_be_visible()
        # The settings header moves the entire modal.
        header = page.get_by_text('插件设置', exact=True).last
        # Use the actual border handles and their common modal parent.
        width_handle = page.locator('div.absolute.right-0.top-0.bottom-4')
        shell = width_handle.locator('..')

        async def drag(locator, dx, dy):
            box = await locator.bounding_box()
            await page.mouse.move(box['x'] + box['width']/2, box['y'] + box['height']/2)
            await page.mouse.down()
            await page.mouse.move(box['x'] + box['width']/2 + dx, box['y'] + box['height']/2 + dy, steps=5)
            await page.mouse.up()

        before = await shell.bounding_box()
        await drag(header, 35, 25)
        moved = await shell.bounding_box()
        assert abs(moved['x'] - before['x'] - 35) < 2
        assert abs(moved['y'] - before['y'] - 25) < 2
        await drag(width_handle, 70, 20)
        wide = await shell.bounding_box()
        assert abs(wide['width'] - moved['width'] - 70) < 2
        assert abs(wide['height'] - moved['height']) < 2
        await drag(page.locator('div.absolute.bottom-0.left-0.right-4'), 20, 65)
        tall = await shell.bounding_box()
        assert abs(tall['height'] - wide['height'] - 65) < 2
        assert abs(tall['width'] - wide['width']) < 2
        await expect(shell).to_have_attribute('data-vpe-focused', 'true')
        await page.get_by_role('tab', name='外观', exact=True).click()
        await page.get_by_label('弹窗聚焦发光颜色').fill('#ff2200')
        strength = page.get_by_label('发光强度')
        await strength.fill('0')
        assert not await shell.evaluate('el => el.style.boxShadow')
        await strength.fill('60')
        await page.get_by_label('发光范围').fill('23')
        await page.wait_for_timeout(1150)
        assert cfg['editor_appearance']['focus_glow_color'] == '#ff2200'
        assert cfg['editor_appearance']['focus_glow_strength'] == 60
        assert cfg['editor_appearance']['focus_glow_radius'] == 23
        await expect(shell).to_have_css('box-shadow', __import__('re').compile('23px'))
        await page.mouse.click(12, 12)
        await expect(shell).to_have_attribute('data-vpe-focused', 'false')
        await page.keyboard.press('Escape')
        await expect(shell).to_be_visible()
        await page.wait_for_timeout(200)
        assert '23px' not in await shell.evaluate('el => getComputedStyle(el).boxShadow')
        await header.click()
        await expect(shell).to_have_attribute('data-vpe-focused', 'true')
        await page.keyboard.press('Escape')
        await expect(shell).to_have_count(0)
        await page.reload()
        await page.get_by_role('button', name='插件设置', exact=True).click()
        await page.get_by_role('tab', name='外观', exact=True).click()
        await expect(strength).to_have_value('60')
        await page.mouse.click(*point)
        await expect(content).to_be_focused()
        await page.keyboard.insert_text('edited')
        await expect(content).to_contain_text('edited')
        await page.get_by_role('button', name='插件设置', exact=True).click()
        await page.keyboard.press('Escape')
        await expect(shell).to_have_count(0)
        assert 'edited' in (await page.locator('body').get_attribute('data-synced') or '')
        assert not errors, errors
        await browser.close()
        print('Tag clicks, selection, settings, model popup, drag, resize, glow and Escape sync passed')


asyncio.run(main())
