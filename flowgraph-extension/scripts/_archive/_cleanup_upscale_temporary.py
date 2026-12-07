from pathlib import Path
root=Path(r'E:\Flow_veo\flowgraph-extension\scripts')
temporary=[
 'probe_image_upscale_actual_menu.mjs','probe_image_upscale_submenu.mjs',
 'probe_real_image_upscale_download.mjs','probe_upscale_download_history.mjs',
 'probe_image_upscale_delayed.mjs','inspect_upscaled_image_dimensions.py',
 'inspect_upscale_canvas_handles.mjs','patch_exact_image_upscale_capture.py',
 'remove_image_upscale_dead_block.py','qa_upscale_ui_backup_inspect.mjs',
 'qa_upscale_open_palette.mjs','probe_video_upscale_real_menu.mjs',
 'probe_real_video_upscale_1080.mjs','probe_video_upscale_legacy_api.mjs',
 'fix_video_upscale_probe_click.py','patch_video_upscale_exact_capture.py',
 'patch_video_upscale_runtime.py','patch_upscale_wait_editor.py',
 'patch_upscale_editor_menu.py','patch_image_upscale_menu_v2.py',
 'fix_upscale_regex.py','patch_upscale_wait_editor.py',
 'probe_editor_more_buttons.mjs','probe_image_editor_controls_wait.mjs',
 'patch_upscale_wait_editor.py','patch_upscale_wait_editor.py',
 'inspect_video_upscale_menu_live.mjs',
 'inspect_upscale_ui_run_gate.mjs','confirm_upscale_studio_experimental.mjs',
 'patch_upscale_wait_editor.py','patch_upscale_editor_menu.py',
 'patch_image_upscale_local_artifact.py','fix_upscale_spa_return.py',
 'fix_draft_duration_test.py','patch_upscale_editor_menu.py',
 'fix_image_upscale_contract_test.py','patch_image_upscale_menu_v2.py',
 'fix_upscale_header_download.py','fix_image_upscale_menu_race.py',
 'fix_video_menu_test_interpolation.py','fix_video_upscale_wait_no_duplicates.py',
 'derive_image_upscale_canvas_e2e.py','derive_upscale_4k_entitlement_checks.py',
 'upscale_update_capability_metadata.py','guard_upscale_to_i2v_provider.py',
 'fix_flow_dom_upload_upscale_test.py','fix_upscale_download_boundary_contract.py',
 'inspect_upscale_e2e_media_surfaces.py','fix_upscale_menu_test_interpolation.py',
 'diag_image_editor_after_fail.mjs','patch_upscale_wait_editor.py',
]
removed=[]
for name in dict.fromkeys(temporary):
 p=root/name
 if p.exists():p.unlink();removed.append(name)
print('Removed',len(removed),'one-off diagnostics and patch scripts.')
print('Kept reusable UI E2E and bridge checks, IndexedDB verification scripts and evidence.')
