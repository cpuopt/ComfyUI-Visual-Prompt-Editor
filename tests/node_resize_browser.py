"""Run against Vite on port 5178. Exercise the actual card and DOM widget sizing hook."""
import os
from playwright.sync_api import sync_playwright


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    page = browser.new_page()
    page.route("**/node-resize.html", lambda route: route.fulfill(content_type="text/html", body="""
      <div id="host"></div>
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
          const input = host.querySelector('input[type="text"]')
          if (preview.getBoundingClientRect().bottom > input.getBoundingClientRect().top) throw Error('overlap')
          return [host.scrollWidth, host.scrollHeight, preview.offsetWidth, preview.offsetHeight]
        }""")
        assert sizes[:2] == [width, height], sizes
        return sizes[2:]

    for count in (0, 1, 5):
        page.reload()
        page.wait_for_selector("textarea", timeout=5000)
        page.evaluate("images(" + str(count) + ")")
        assert resize(200, minimum)[1] < 10
        assert page.locator('[tabindex="0"].group > img').count() == min(count, 1)
        assert resize(480, minimum)[0] < 116
        assert resize(280, 460)[1] > 108
        handle = page.locator('.cursor-ns-resize').last
        handle.hover()
        page.mouse.down()
        page.mouse.move(120, 600, steps=5)
        page.mouse.up()
        assert page.evaluate("minimum()") == minimum
        assert resize(200, minimum)[1] < 10
        handle.hover()
        page.mouse.down()
        page.mouse.move(100, handle.bounding_box()['y'] + 84, steps=5)
        page.mouse.up()
        page.wait_for_timeout(100)
        height = page.locator('[tabindex="0"].group').evaluate("el => el.offsetHeight")
        assert height >= 75, (count, height)
    browser.close()
    print("Node resize passed")
