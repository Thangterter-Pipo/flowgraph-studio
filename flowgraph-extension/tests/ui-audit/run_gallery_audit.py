"""Isolated UI audit: all FlowGraph node kinds, two themes, two widths. No provider actions."""
import json
import os
import socket
import subprocess
import time
import urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OUT = Path("E:/Flow_veo/AutomationAAE/reports/flowgraph-node-catalog-v1.json")
OUT.parent.mkdir(parents=True, exist_ok=True)
with socket.socket() as s:
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
server = subprocess.Popen(["cmd.exe", "/c", "npx", "vite", "--host", "127.0.0.1", "--port", str(port),
                           "--strictPort"], cwd=str(ROOT), stdout=subprocess.DEVNULL,
                          stderr=subprocess.DEVNULL, creationflags=subprocess.CREATE_NEW_PROCESS_GROUP)
try:
    url = f"http://127.0.0.1:{port}/tests/ui-audit/gallery.html"
    for _ in range(90):
        try:
            with urllib.request.urlopen(url, timeout=1) as res:
                if res.status == 200:
                    break
        except Exception:
            time.sleep(.3)
    else:
        raise RuntimeError("Vite test gallery did not start")
    with sync_playwright() as p:
        installed = sorted((Path.home() / "AppData/Local/ms-playwright").glob("chromium-*/chrome-win64/chrome.exe"))
        if not installed:
            raise RuntimeError("Chromium is not installed for Playwright on this machine")
        browser = p.chromium.launch(headless=True, executable_path=str(installed[-1]))
        page = browser.new_page(viewport={"width": 1440, "height": 900}, device_scale_factor=1)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(url, wait_until="commit", timeout=100000)
        page.locator('[data-testid="node-kind"]').wait_for(timeout=15000)
        kinds = page.locator('[data-testid="node-kind"] option').evaluate_all(
            "(items)=>items.map(x=>x.value)")
        findings = []
        coverage = []
        for theme in ["modern-minimal-dark", "modern-minimal-light"]:
            page.locator('[data-testid="theme"]').select_option(theme)
            for width, height in [(1440, 900), (768, 1024), (390, 844)]:
                page.set_viewport_size({"width": width, "height": height})
                for kind in kinds:
                    page.locator('[data-testid="node-kind"]').select_option(kind)
                    page.locator(".fg-node-inspector").wait_for()
                    result = page.evaluate("""() => {
                      const node=document.querySelector('.flow-card-stitch');
                      const inspector=document.querySelector('.fg-node-inspector');
                      const sel=[...inspector.querySelectorAll('select')];
                      const text=[...inspector.querySelectorAll('input[type=text],input[type=number],textarea')];
                      const ci=getComputedStyle(inspector),nr=node?.getBoundingClientRect(),ir=inspector.getBoundingClientRect();
                      return {
                        kind:document.querySelector('[data-testid=node-kind]').value,
                        title:node?.querySelector('.card-title')?.textContent?.trim()||'',
                        nodeFound:!!node, inspectorFound:!!inspector,
                        inspectorRect:{left:ir.left,right:ir.right,top:ir.top,bottom:ir.bottom,width:ir.width},
                        nodeRect:nr?{left:nr.left,right:nr.right,top:nr.top,width:nr.width,height:nr.height}:null,
                        ports:[...node?.querySelectorAll('.single-port-anchor')||[]].map(anchor=>{
                          const button=anchor.querySelector('.single-port-button');
                          const handle=anchor.querySelector('.single-port-core');
                          const b=button?.getBoundingClientRect(),h=handle?.getBoundingClientRect();
                          return {side:anchor.classList.contains('in')?'in':'out',
                            center:b?{x:b.left+b.width/2,y:b.top+b.height/2}:null,
                            handleCenter:h?{x:h.left+h.width/2,y:h.top+h.height/2}:null,
                            buttonSize:b?.width};
                        }),
                        controls:sel.length+text.length,
                        inputLabels:[...inspector.querySelectorAll('label')].map(el=>el.textContent?.trim().slice(0,48)),
                        controlsNamed:[...sel,...text].every(el=>el.closest('label')||el.getAttribute('aria-label')),
                        nodeUnnamedControls:[...node.querySelectorAll('input:not([type=hidden]),textarea,button,[role=combobox]')]
                          .filter(el=>{const cs=getComputedStyle(el);const r=el.getBoundingClientRect();
                            return cs.display!=='none' && r.width>0 && r.height>0
                              && !el.getAttribute('aria-label')&&!el.getAttribute('aria-labelledby')
                              && !el.getAttribute('title')&&!el.closest('label')
                              && !(el.textContent||'').trim()
                          }).map(el=>({tag:el.tagName,cls:String(el.className).slice(0,100)})),
                        overflow:document.documentElement.scrollWidth>innerWidth+1,
                        viewport:{width:innerWidth,height:innerHeight},
                        inspectorPosition:ci.position,
                        inspectorFont:ci.fontSize,
                        smallFonts:[...node?.querySelectorAll('strong,span,button,textarea,input')||[]]
                          .filter(el=>{const c=getComputedStyle(el);return c.display!=='none'&&parseFloat(c.fontSize)<11;}).length,
                      };
                    }""")
                    result["theme"]=theme
                    coverage.append(result)
                    if not result["nodeFound"] or not result["inspectorFound"] or not result["controlsNamed"] or result["overflow"] or result["nodeUnnamedControls"]:
                        findings.append(result)
                    # Port and XYFlow handle must visually align on the same
                    # edge and on the vertical center of the entire node.
                    nr = result["nodeRect"]
                    for port in result["ports"]:
                        if not nr or not port["center"] or not port["handleCenter"]:
                            findings.append({"kind": kind, "theme": theme, "viewport": width, "issue": "missing-port-geometry"})
                            continue
                        center, handle = port["center"], port["handleCenter"]
                        expected_x = nr["left"] if port["side"] == "in" else nr["right"]
                        expected_y = nr["top"] + nr["height"] / 2
                        if (abs(center["x"] - expected_x) > 1.5
                                or abs(center["y"] - expected_y) > 1.5
                                or abs(center["x"] - handle["x"]) > 1.5
                                or abs(center["y"] - handle["y"]) > 1.5):
                            findings.append({"kind": kind, "theme": theme, "viewport": width,
                                             "issue": "port-position-mismatch", "port": port, "nodeRect": nr})
                    if result["inspectorRect"]["right"] > width + 1 or result["inspectorRect"]["left"] < -1:
                        findings.append({"layoutOutOfViewport":True,**result})
                print(theme,width,"rendered",len(kinds),"errors",len(errors),"findings",len(findings),flush=True)
        # Real DOM interaction tests: clicks, selects, blur commits and lock gating.
        page.set_viewport_size({"width": 390, "height": 844})
        page.locator('[data-testid="theme"]').select_option("modern-minimal-dark")
        interactions = []
        def select_kind(kind):
            page.locator('[data-testid="node-kind"]').select_option(kind)
        def current_config():
            return json.loads(page.locator('[data-testid="config"]').inner_text())
        def verify_config(kind, selector, action, key, expected):
            select_kind(kind)
            control = page.locator(selector)
            if action == "select":
                control.select_option(expected)
            elif action == "fill":
                control.fill(expected)
                page.locator(".fg-node-inspector-header").click()
            page.wait_for_timeout(75)
            actual = current_config().get(key)
            result = {"kind":kind,"key":key,"expected":expected,"actual":actual,"passed":actual==expected}
            interactions.append(result)
            if not result["passed"]:
                findings.append(result)
        verify_config("t2v", 'select[aria-label="Thời lượng"]', "select", "duration", "5 seconds")
        verify_config("prompt", '.fg-node-inspector textarea', "fill", "prompt", "Prompt từ kiểm thử keyboard")
        verify_config("sceneGroup", '.fg-node-inspector input', "fill", "sceneName", "Phân cảnh QC")
        verify_config("note", '.fg-node-inspector textarea', "fill", "note", "Ghi chú được lưu")
        verify_config("storyboardSplit", 'select[aria-label="Bố cục lưới"]', "select", "gridFormat", "2x2")
        verify_config("videoConcat", 'select[aria-label="Chuyển cảnh"]', "select", "transition", "cut")
        select_kind("t2v")
        page.locator('[data-testid="locked"]').check()
        locked_ok = page.locator(".fg-node-inspector select").evaluate_all(
            "(items)=>items.length===4&&items.every(x=>x.disabled)")
        interactions.append({"kind":"t2v","key":"locked","passed":locked_ok})
        if not locked_ok: findings.append({"kind":"t2v","issue":"locked-inspector-inputs"})
        page.locator('[data-testid="locked"]').uncheck()
        # Regression: body-portal dropdown must match each root theme (the
        # former global dark CSS made x2/x3/x4 unreadable on a white surface).
        def lightness(rgb):
            parts = [float(x.strip()) / 255.0 for x in rgb[rgb.index("(")+1:rgb.index(")")].split(",")[:3]]
            linear = [v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4 for v in parts]
            return sum(v * weight for v, weight in zip(linear, (.2126, .7152, .0722)))
        for theme in ("modern-minimal-dark", "modern-minimal-light"):
            page.locator('[data-testid="theme"]').select_option(theme)
            select_kind("t2i")
            page.locator('.custom-combobox-wrap.batch-wrap').click()
            page.locator('.flowgraph-combobox-portal').wait_for()
            colors = page.locator('.flowgraph-combobox-portal').evaluate("""el=>{
              const item=el.querySelector('.custom-combobox-option:not(.selected)');
              const active=el.querySelector('.custom-combobox-option.selected');
              const cs=getComputedStyle(el),ic=getComputedStyle(item),ac=getComputedStyle(active);
              const r=el.getBoundingClientRect();
              return {background:cs.backgroundColor,foreground:ic.color,
                selectedBackground:ac.backgroundColor,selectedForeground:ac.color,
                width:r.width, left:r.left, right:r.right};
            }""")
            contrast = (max(lightness(colors["foreground"]),lightness(colors["background"]))+.05) / (min(lightness(colors["foreground"]),lightness(colors["background"]))+.05)
            selected_contrast = (max(lightness(colors["selectedForeground"]),lightness(colors["selectedBackground"]))+.05) / (min(lightness(colors["selectedForeground"]),lightness(colors["selectedBackground"]))+.05)
            passed = contrast >= 4.5 and selected_contrast >= 4.5 and colors["left"] >= -1 and colors["right"] <= 391
            interactions.append({"kind":"t2i","key":"batch-portal-colors","theme":theme,
                                 "contrast":round(contrast,2),"selectedContrast":round(selected_contrast,2),"passed":passed})
            if not passed: findings.append({"kind":"t2i","issue":"batch-dropdown-contrast","theme":theme,"colors":colors})
            page.keyboard.press("Escape")
        page.locator('[data-testid="theme"]').select_option("modern-minimal-dark")
        select_kind("t2v")
        shot_path = str(OUT.with_name("flowgraph-node-t2v-mobile-dark.png"))
        page.screenshot(path=shot_path)
        browser.close()
    report={"timestamp":time.strftime("%Y-%m-%dT%H:%M:%S"),"kinds":kinds,"totalKinds":len(kinds),
            "testedConfigurations":len(coverage),"interactions":interactions,
            "screenshot":shot_path,"findings":findings,"pageErrors":errors,"coverage":coverage}
    OUT.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding="utf-8")
    print("SAVED",OUT,"KINDS",len(kinds),"CONFIGS",len(coverage),"FINDINGS",len(findings),"ERRORS",len(errors))
finally:
    subprocess.run(["taskkill","/PID",str(server.pid),"/T","/F"],capture_output=True)
