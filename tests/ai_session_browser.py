"""Run with Vite on 5178. Uses delayed responses without calling an AI provider."""
import os
import json
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.storage import DEFAULT_CONFIG


def main():
    config = {**DEFAULT_CONFIG, "llm": {"providers": [
        dict(id="test", name="Local", base_url="https://example.invalid", models=["alpha", "beta"])
    ]}}
    pending = []
    errors = []
    chats = {}

    def route(r):
        if "/vpe/chat" in r.request.url:
            if r.request.url.endswith("/generate"):
                pending.append(r)
                return
            key = r.request.url.split("/")[-1]
            if r.request.method == "POST":
                key = str(len(chats) + 1)
                chats[key] = dict(id=key, model="", title="", messages=[], revision=0, updated_at=1,
                                  draft="", draft_images=[], system_prompt="")
            if r.request.method == "PATCH":
                body = r.request.post_data_json
                chats[key]["revision"] += 1
                if "model" in body:
                    chats[key]["model"] = body["model"]
            return r.fulfill(json={"ok": True, "data": list(chats.values()) if key == "chat" else chats[key]})
        if r.request.url.endswith("/llm/run"):
            pending.append(r)
            return
        data = config if r.request.url.endswith("/config") else {"items": []}
        r.fulfill(json={"ok": True, "data": data})

    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"))
        page = browser.new_page(viewport={"width": 1440, "height": 940})
        page.set_default_timeout(6000)
        page.on("pageerror", lambda e: errors.append(e.stack))
        page.route("**/api/v1/vpe/**", route)
        page.goto("http://127.0.0.1:5178/tests/tagger-harness.html")
        page.evaluate("""async () => {
          const {createNodeSession} = await import('/src/ai/nodeSession.ts');
          const {VisualPromptModalHost} = await import('/src/modal/modalHost.ts');
          const {VpeApiClient} = await import('/src/api/client.ts');
          const api = new VpeApiClient(), config = await api.getConfig(), sessions = {};
          window.showNode = (id, reload=false) => {
            if (reload || !sessions[id]) sessions[id] = createNodeSession(api, id);
            window.modal = new VisualPromptModalHost({
              api, config, aiSession:sessions[id], initialText:'original', dictKeys:new Set(),
              previewCollection:{items:[{id:'img', asset_hash:'a'.repeat(64)}],active_index:0},
              onTextSync:()=>{}, onConfigUpdated:()=>{}, onDictSynced:async()=>{}, onClose:()=>{}
            });
          };
          showNode('a');
        }""")
        dock = page.locator(".vpe-dock-wrap")
        dock.get_by_text("展开 AI 辅助编辑").click()
        for index, model in enumerate(["alpha", "beta"]):
            if index:
                dock.get_by_role("button", name="反推", exact=True).click()
            dock.get_by_text("请选择模型", exact=True).click()
            page.get_by_role("option", name=model).click()
            with page.expect_request("**/llm/run"):
                dock.locator('button[title^="执行 AI"]').click()
            page.evaluate("modal.destroy(); showNode('b')")
            if not index:
                dock.get_by_text("展开 AI 辅助编辑").click()
            expect(dock).to_contain_text("请选择模型")
            if index:
                page.evaluate("modal.destroy(); showNode('a')")
                expect(dock.locator('button[title^="正在调用"]')).to_be_disabled()
            req = pending.pop()
            assert req.request.post_data_json["model"] == "@test:" + model
            req.fulfill(json={"ok": True, "data": {"result_text": "answer" + model}})
            if not index:
                page.wait_for_timeout(150)
                expect(dock).not_to_contain_text("answeralpha")
                page.evaluate("modal.destroy(); showNode('a')")
            expect(dock).to_contain_text("answer" + model)
            page.evaluate("modal.destroy(); showNode('a', true)")
            expect(dock).to_contain_text("answer" + model)
            dock.get_by_text("丢弃", exact=True).click()
            expect(dock).not_to_contain_text("answer" + model)
        dock.get_by_role("button", name="对话", exact=True).click()
        dock.get_by_text("请选择模型", exact=True).click()
        page.get_by_role("option", name="alpha").click()
        expect(dock).to_contain_text("alpha")
        page.evaluate("""async () => {
          window.chat = (await import('/src/ai/chat.ts')).chat;
          await chat.create();
          await chat.update('settings', {model:'@test:beta'});
          await chat.switchTo('1');
        }""")
        expect(dock).to_contain_text("alpha")
        page.evaluate("chat.create()")
        assert chats["3"]["model"] == "@test:beta"
        with page.expect_request("**/chat/3/generate"):
            page.evaluate("chat.setDraft('hello'); window.reply = chat.generate(); void 0")
        page.evaluate("modal.destroy()")
        chats["3"].update(revision=3, draft="", messages=[
            dict(id="reply", role="assistant", text="finished in background", status="complete", images=[])
        ])
        pending.pop().fulfill(content_type="text/event-stream", body="data: " +
                              json.dumps(dict(type="done", conversation=chats["3"])) + "\n\n")
        page.evaluate("reply.then(() => showNode('a'))")
        expect(dock).to_contain_text("finished in background")
        assert not errors, errors
        browser.close()


if __name__ == "__main__":
    main()
