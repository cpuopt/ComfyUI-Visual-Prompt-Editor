"""Start Vite on 5178 before running this browser regression."""
import os
import sys
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright, expect

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.storage import DEFAULT_CONFIG


def main():
    calls, errors = [], []

    def route(r):
        path = urlsplit(r.request.url).path
        if '/assets/' in path:
            return r.fulfill(content_type='image/svg+xml', body='<svg xmlns="http://www.w3.org/2000/svg" width="240" height="200"/>')
        if path.endswith('/tagger/run'):
            calls.append(r.request.post_data_json)
            data = dict(model='wd-eva02-large-tagger-v3', tags=['blue_sky', 'clouds'])
        elif path.endswith('/config'):
            data = DEFAULT_CONFIG
        else:
            data = {'items': []}
        r.fulfill(json={'ok': True, 'data': data})

    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'))
        page = browser.new_page(viewport={'width': 1440, 'height': 940})
        page.set_default_timeout(5000)
        page.on('pageerror', lambda e: errors.append(e.stack))
        page.route('**/api/v1/vpe/**', route)
        page.goto('http://127.0.0.1:5178/tests/tagger-harness.html')
        dock = page.locator('.vpe-dock-wrap')
        def button(label):
            return dock.get_by_role('button', name=label, exact=True)

        page.locator('#app').get_by_title('反推Tagger').click()
        dialog = page.get_by_role('alertdialog')
        general = dialog.get_by_label('普通标签阈值')
        character = dialog.get_by_label('角色标签阈值')
        limit = dialog.get_by_label('最大标签数')
        start = dialog.get_by_role('button', name='开始反推')
        expect(general).to_have_value('0.35')
        expect(character).to_have_value('0.85')
        expect(limit).to_have_value('50')
        general.fill('1.1')
        expect(start).to_be_disabled()
        general.fill('0.42')
        character.fill('0.76')
        limit.fill('1.5')
        expect(start).to_be_disabled()
        limit.fill('17')
        assert not calls
        start.click()
        expect(dock).to_contain_text('blue sky, clouds')
        expect(button('追加')).to_have_attribute('aria-pressed', 'true')
        button('替换').click()
        expect(dock).to_contain_text('original')
        button('丢弃').click()
        expect(page.locator('.cm-content')).to_contain_text('original')
        expect(page.locator('.cm-content')).not_to_contain_text('clouds')
        page.locator('aside .vpe-preview-img-wrap').click(button='right')
        page.get_by_role('menuitem', name='反推Tagger').click()
        limit.fill('5')
        dialog.get_by_role('button', name='取消').click()
        expect(dialog).not_to_be_visible()
        assert len(calls) == 1
        page.locator('aside .vpe-preview-img-wrap').click(button='right')
        page.get_by_role('menuitem', name='反推Tagger').click()
        expect(limit).to_have_value('17')
        start.click()
        button('应用').click()
        expect(page.locator('body')).to_have_attribute('data-synced', 'original\nblue sky, clouds')
        page.locator('aside').get_by_title('反推Tagger').click()
        start.click()
        button('替换').click()
        button('应用').click()
        expect(page.locator('body')).to_have_attribute('data-synced', 'blue sky, clouds')
        rail = page.locator('aside')
        main = page.locator('main')
        width = rail.bounding_box()['width']
        stage_width = main.bounding_box()['width']
        page.get_by_role('button', name='收起左侧栏').click()
        expect(rail).to_be_hidden()
        assert main.bounding_box()['width'] >= stage_width + width - 1
        expect(page.locator('.cm-content')).to_contain_text('blue sky, clouds')
        page.get_by_role('button', name='展开左侧栏').click()
        expect(rail).to_be_visible()
        assert abs(rail.bounding_box()['width'] - width) < 1
        page.get_by_role('button', name='收起左侧栏').click()
        page.reload()
        page.locator('#app img').first.click(button='right')
        page.get_by_role('menuitem', name='反推Tagger').click()
        expect(general).to_have_value('0.42')
        expect(character).to_have_value('0.76')
        expect(limit).to_have_value('17')
        start.click()
        expect(dock).to_contain_text('blue sky, clouds')
        expect(rail).to_be_hidden()
        page.get_by_role('button', name='展开左侧栏').click()
        expect(rail).to_be_visible()
        assert calls == [dict(asset_hash='b' * 64, general_threshold=.42,
                              character_threshold=.76, max_tags=17)] * 4, calls
        assert not errors, errors
        browser.close()
        print('Tagger preview actions, discard, append and replace passed')


if __name__ == '__main__':
    main()
