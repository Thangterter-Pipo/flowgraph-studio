from pathlib import Path
p=Path('scripts/_director_chat_live_e2e.mjs')
s=p.read_text(encoding='utf-8')
a="const q='Kiểm tra chất lượng toàn bộ các scene hiện tại, tự động xử lý và xuất bản master hoàn chỉnh. Nếu phải sửa hoặc tạo lại cảnh, trình phương án và yêu cầu phê duyệt credit đúng quy trình. Không xuất phim lỗi như bản hoàn chỉnh.';"
assert s.count(a)==1
s=s.replace(a,"const q='Kiểm tra lại Scene 3 node 6 vừa render (mediaId 2ce1ccc1-67f4-49cb-a90b-e2a14e4f94fb) và Stitch node 9 mới. Gọi run_autonomous_qc với nodeIds 6,9, limit 2, fresh true; sau đó gọi get_quality_action_plan để xác nhận toàn bộ 4 scene. Chỉ kiểm tra; tuyệt đối không chỉnh prompt hoặc tạo thêm media. Chỉ xuất master nếu tất cả cảnh đạt chuẩn; nếu không đạt, báo blocker cụ thể.';")
Path('scripts/_director_scene3_verify_chat.mjs').write_text(s,encoding='utf-8')
