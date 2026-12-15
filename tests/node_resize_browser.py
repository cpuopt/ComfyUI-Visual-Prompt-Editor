"""Run against Vite on port 5178. Exercise the actual card and DOM widget sizing hook."""
import os
from playwright.sync_api import sync_playwright


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    page = browser.new_page()
    page.route("**/node-resize.html", lambda route: route.fulfill(content_type="text/html", body="""
      <div id="host" style="margin-top: 48px"></div>
      <script type="module">
        import "/src/styles.css";
        import { ComfyHostAdapter } from "/src/host/adapter.ts";
        const host = document.querySelector("#host");
        const node = {
          properties: {},
          addDOMWidget(name, type, root, opts) {
            host.appendChild(root);
            window.minimum = opts.getMinHeight;
          },
          setSize([w, h]) {
            this.size = [w, h];
            host.style.width = w + 'px';
            host.style.height = h + 'px';
          }
        };
        node.setSize([280, 460]);
        new ComfyHostAdapter().attachToNode(node);
        window.resizeCard = (w,h) => node.setSize([w, Math.max(h, minimum())]);
        window.images = count => node.onConfigure({ properties: { vpe_meta: {
          schema_version: 2, previews: Array.from({length:count}, (_,i) => ({
            id:String(i), inline_base64:'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="100" height="200"/>'
          }))
        } } });
      </script>
    """))
    page.goto("http://127.0.0.1:5178/node-resize.html")
    page.wait_for_selector("textarea", timeout=5000)
    minimum = page.evaluate("minimum()")
    assert minimum < 260

    def resize(width, height):
        page.evaluate("([w,h]) => resizeCard(w,h)", [width, height])
        page.wait_for_timeout(100)
        sizes = page.evaluate("""() => {
          const host = document.querySelector('#host')
          const preview = host.querySelector('[tabindex="0"].group')
          const separator = host.querySelector('label input[placeholder=", "]').getBoundingClientRect()
          const card = host.getBoundingClientRect()
          const prompt = host.querySelector('textarea').getBoundingClientRect()
          const url = host.querySelector('.vpe-url').getBoundingClientRect()
          const button = host.querySelector('.vpe-card > button').getBoundingClientRect()
          const image = preview.getBoundingClientRect()
          if (prompt.top < card.top || button.bottom > card.bottom || button.width !== card.width)
            throw Error('card bounds')
          if (image.left > prompt.left) {
            if (prompt.bottom > separator.top || separator.bottom > url.top || url.bottom > button.top ||
                Math.max(url.right, separator.right, prompt.right) > image.left || image.bottom > button.top)
              throw Error('horizontal layout')
          } else if (prompt.bottom > image.top || image.bottom > url.top ||
                     url.bottom > separator.top || separator.bottom > button.top) throw Error('vertical layout')
          return [host.scrollWidth, host.scrollHeight, preview.offsetWidth, preview.offsetHeight, prompt.height]
        }""")
        assert sizes[:2] == [width, height], sizes
        return sizes[2:]

    for count in (0, 1, 5):
        page.reload()
        page.wait_for_selector("textarea", timeout=5000)
        page.evaluate("images(" + str(count) + ")")
        small = resize(200, minimum)
        assert 46 <= small[2] <= 50, small
        assert page.locator('[tabindex="0"].group > img').count() == min(count, 1)
        assert resize(480, minimum)[0] < 180
        tall = resize(280, 510)
        medium = resize(280, 475)
        short = resize(280, 365)
        assert tall[2] > medium[2] > short[2] == small[2], (tall, medium, short)
        assert tall[1] == medium[1] > short[1], (tall, medium, short)
        assert resize(280, 460)[1] > 108
        # Force a zero-size layout, then restore at a different aspect ratio.
        # Read synchronously, before any observer or animation frame can run.
        page.evaluate("""() => {
          const host = document.querySelector('#host')
          const box = host.querySelector('[tabindex="0"].group')
          for (const [w, h] of [[540, 300], [280, 460], [540, 300], [280, 460]]) {
            host.style.display = 'none'
            if (box.offsetWidth) throw Error('preview still visible')
            resizeCard(w, h)
            host.style.display = ''
            const wide = w === 540
            if (wide ? box.offsetWidth <= 0 || box.offsetWidth > w * .48 : box.offsetWidth !== w)
              throw Error('stale preview width: ' + box.offsetWidth)
            const img = box.querySelector('img')
            if (img && (img.offsetWidth > box.clientWidth || img.offsetHeight > box.clientHeight))
              throw Error('thumbnail overflow')
          }
        }""")
        handle = page.locator('.cursor-ns-resize').last
        handle.hover()
        page.mouse.down()
        page.mouse.move(120, 600, steps=5)
        page.mouse.up()
        assert page.evaluate("minimum()") == minimum
        assert resize(200, minimum)[2] == small[2]
        handle.hover()
        page.mouse.down()
        page.mouse.move(100, handle.bounding_box()['y'] + 84, steps=5)
        page.mouse.up()
        page.wait_for_timeout(100)
        height = page.locator('[tabindex="0"].group').evaluate("el => el.offsetHeight")
        assert height >= 75, (count, height)
    browser.close()
    print("Node resize passed")
