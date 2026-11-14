from pathlib import Path
names=[
'_apply_scene4_p0.py','_cleanup_scene4_temp.py','_scene4_cdp_network_probe.mjs',
'_scene4_cdp_probe_edit_tmp.py','_scene4_signature_fix_tmp.py',
'_scene4_download_inventory_tmp.py','_scene4_recent_downloads_tmp.py',
'_scene4_prompt_signature_diff.mjs','_scene4_receipt_check.mjs',
'_scene4_stitch_buttons.mjs','_scene4_tabs_readonly_tmp.mjs',
'_scene4_ui_run_preflight.mjs','_scene4_open_run_menu.mjs',
'_scene4_click_flowui.mjs','_scene4_retry_stitch_only.mjs',
'_scene4_safe_continue_check.mjs',
'_scene4_preflight_state.mjs',
]
removed=[]
for n in names:
 p=Path('scripts')/n
 if p.is_file():p.unlink();removed.append(n)
print('cleaned',len(removed),'temporary files')
for n in ['_scene4_progress_probe.mjs','_scene4_download_exact_video.mjs','_scene4_probe_sources.py','_scene4_create_15s_master.py']:
 print('retained',n,(Path('scripts')/n).exists())
