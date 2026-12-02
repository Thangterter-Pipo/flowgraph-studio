"""Chrome isolated smoke: guards, overlays, dropdown portal and theme. Never real credits."""
import tempfile,json
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[2]
report=Path("E:/Flow_veo/evidence/ui_audit/post_polish_interaction_check.json")
results=[]
def record(case,passed,details=""): results.append(dict(case=case,status="SKIPPED" if passed is None else ("PASS" if passed else "FAIL"),details=str(details)[:300]))
with sync_playwright() as pw,tempfile.TemporaryDirectory(prefix="fg-ui-") as tmp:
    chromium=sorted((Path.home()/"AppData/Local/ms-playwright").glob("chromium-*/chrome-win64/chrome.exe"))[-1]
    args=["--disable-extensions-except="+str(root/"dist"),"--load-extension="+str(root/"dist")]
    ctx=pw.chromium.launch_persistent_context(tmp,headless=True,executable_path=str(chromium),args=args,viewport={"width":1536,"height":756})
    try:
        sw=ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker",timeout=15000)
        page=ctx.new_page()
        errors=[]
        page.on("pageerror",lambda e:errors.append(str(e)[:200]))
        page.goto(f"chrome-extension://{sw.url.split('/')[2]}/studio.html",wait_until="domcontentloaded")
        page.get_by_role("button",name="Làm việc Cục bộ (Offline)").click(timeout=15000)
        page.locator('.copilot-canvas-actions .fg-btn').first.wait_for()
        width=page.locator('.copilot-canvas-actions .fg-btn').first.evaluate("(e)=>e.getBoundingClientRect().width")
        record("canvas-toolbar-min36",width>=36,width)
        search=page.locator("#sidebar-node-search")
        search.focus()
        css=search.evaluate("""e=>({inputOutline:getComputedStyle(e).outlineStyle,
            wrapperOutline:getComputedStyle(e.closest('.sidebar-modern-search')).outlineStyle})""")
        record("node-search-single-focus-owner",css["inputOutline"]=="none" and css["wrapperOutline"]!="none",css)
        search.blur()
        # Offline isolation has no Google project and intentionally locks the node palette.
        palette=page.locator(".palette-node").filter(has_text="Prompt").first
        unlocked=palette.get_attribute('aria-disabled')!='true'
        dialogs=[]
        def decline(d):
            dialogs.append(d.message[:170]);d.dismiss()
        page.on("dialog",decline)
        if unlocked:
            palette.dblclick()
            page.wait_for_timeout(250)
            count=page.locator(".react-flow__node").count()
            record("offline-prompt-creation",count>0,count)
            page.locator('.copilot-canvas-actions summary').click()
            page.locator('.copilot-canvas-actions details > button').click()
            page.wait_for_timeout(150)
            backdrop = page.locator('.fg-confirm-backdrop')
            if backdrop.count() > 0:
                cancel_btn = backdrop.locator('button').filter(has_text='Hủy').first
                if cancel_btn.count() > 0:
                    cancel_btn.click()
                    page.wait_for_timeout(100)
                record("canvas-reset-confirm-cancel", page.locator('.fg-confirm-backdrop').count()==0 and page.locator(".react-flow__node").count()==count, "confirm modal cancelled")
            else:
                record("canvas-reset-confirm-cancel", bool(dialogs) and page.locator(".react-flow__node").count()==count, dialogs)
            page.locator('.copilot-canvas-actions summary').click()
        else:
            record("p0-guard-e2e-requires-connected-project",None,"Offline palette correctly locked")
        page.locator('.open-templates-btn').click()
        modal=page.locator('.templates-modal-window')
        modal.wait_for(timeout=10000)
        launch=page.locator('.tpl-launch-btn').first
        if unlocked and not launch.is_disabled():
            launch.click()
            page.wait_for_timeout(150)
            backdrop2 = page.locator('.fg-confirm-backdrop')
            if backdrop2.count() > 0:
                cancel_btn2 = backdrop2.locator('button').filter(has_text='Hủy').first
                if cancel_btn2.count() > 0:
                    cancel_btn2.click()
                    page.wait_for_timeout(100)
                record("template-overwrite-confirm-cancel",
                       modal.count()>0 and page.locator(".react-flow__node").count()==count,
                       "confirm modal cancelled")
            else:
                record("template-overwrite-confirm-cancel",
                       len(dialogs)>=2 and modal.count()>0 and page.locator(".react-flow__node").count()==count,
                       dialogs[-1] if dialogs else "no dialog")
        else:
            record("template-overwrite-e2e-requires-connected-project",None,"Action locked without project")
        page.locator('.close-modal-btn').click()
        # Media library labels are localized.
        page.locator('.dock-tab-btn').filter(has_text='Media').first.click()
        filters=page.locator('.media-library-filters').inner_text()
        record("media-filter-translations",("Tất cả" in filters and "Ảnh" in filters and "Âm thanh" in filters),filters)
        # Settings key eye + auto save footer, no key read or submission.
        page.locator('.dock-bottom-items .dock-tab-btn').click()
        eye=page.get_by_role('button',name='Hiện API key')
        eye.wait_for(timeout=6000)
        page.locator('.settings-save-footer').wait_for(timeout=6000)
        record("settings-key-visibility",eye.count()==1 and page.locator('.settings-save-footer').count()==1,{"eye":eye.count(),"footer":page.locator('.settings-save-footer').count(),"modal":page.locator('.settings-modal-content').count()})
        if eye.count()==1: eye.click();record("settings-key-toggle",page.get_by_role('button',name='Ẩn API key').count()==1)
        canvas_tab=page.locator('.settings-tab-btn').filter(has_text='Canvas & Theme')
        if canvas_tab.count():
            canvas_tab.click()
            light=page.locator('[data-theme-option="modern-minimal-light"]')
            if light.count():
                light.click()
                page.wait_for_timeout(250)
                theme=page.evaluate("document.documentElement.getAttribute('data-theme')")
                dock=page.locator('.copilot-dock-panel').first
                bg=dock.evaluate("e=>getComputedStyle(e).backgroundColor") if dock.count() else ''
                record('copilot-light-theme-surface',theme=='modern-minimal-light' and bg in ('rgb(248, 250, 252)', 'rgb(255, 255, 255)', 'rgba(255, 255, 255, 0.96)'), (theme,bg))
        page.locator('.settings-close-btn').click()
        # Debug resize handle; keyboard ArrowUp should increase height.
        page.locator('.dock-tab-btn').filter(has_text='Nhật ký').first.click()
        grip=page.locator('.debug-resize-grip')
        try: grip.wait_for(timeout=6000)
        except: pass
        if grip.count():
            before=page.locator('.debug-log-drawer').bounding_box()['height']
            grip.focus();grip.press('ArrowUp')
            after=page.locator('.debug-log-drawer').bounding_box()['height']
            record("debug-drawer-keyboard-resize",after>=before+19,(before,after))
        else: record("debug-drawer-keyboard-resize",False,{"drawer":page.locator('.debug-log-drawer').count(),"openNav":page.locator('.dock-tab-btn.active').all_text_contents()})
        page.locator('.debug-close-btn').click()
        # Test a real node's dropdown portal, not a CSS-only gallery.
        page.locator('.dock-tab-btn').filter(has_text='Node').first.click()
        if unlocked:
            page.locator('.palette-node').filter(has_text='Text to Image').first.dblclick()
            page.wait_for_timeout(250)
            combo=page.locator('.react-flow__node .custom-combobox-wrap').first
            if combo.count():
                combo.click()
                page.locator('.flowgraph-combobox-portal').wait_for(timeout=3500)
                c=page.locator('.flowgraph-combobox-portal').evaluate("""e=>({parent:e.parentElement.tagName,pos:getComputedStyle(e).position,
                    r:e.getBoundingClientRect().toJSON()})""")
                record("node-dropdown-body-fixed",c['parent']=='BODY' and c['pos']=='fixed',c)
            else:
                record("node-dropdown-body-fixed",False,"no combobox on rendered node")
        else:
            record("node-dropdown-body-fixed-unit-tested",None,"Palette locked; portal verified by unit and gallery")
        record("no-js-exceptions",len(errors)==0,errors[:3])
    finally: ctx.close()
report.write_text(json.dumps({"results":results},ensure_ascii=False,indent=2),encoding="utf-8")
print("ISOLATED_UI_SMOKE",len(results),"PASS",sum(x["status"]=="PASS" for x in results),"FAIL",sum(x["status"]=="FAIL" for x in results),"SKIPPED",sum(x["status"]=="SKIPPED" for x in results),"REPORT",report)
for x in results: print(x["status"],x["case"],x["details"])
