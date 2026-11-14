from pathlib import Path
p=Path('scripts/_director_chat_live_e2e.mjs')
s=p.read_text(encoding='utf-8')
a="const q='Kiểm tra chất lượng toàn bộ các scene hiện tại, tự động xử lý và xuất bản master hoàn chỉnh. Nếu phải sửa hoặc tạo lại cảnh, trình phương án và yêu cầu phê duyệt credit đúng quy trình. Không xuất phim lỗi như bản hoàn chỉnh.';"
assert s.count(a)==1
s=s.replace(a,"const q='Đồng ý phê duyệt credit cho Scene 3, tiến hành tạo lại node 6 và xuất bản master hoàn chỉnh ngay lập tức. Dùng bằng chứng QC hiện hành, plan_selective_repair cho node 6 rồi apply_selective_repair để mở cổng duyệt sửa prompt, sau đó xin duyệt Continue render đúng node 6. Không render lại node 2, 4, 8; QC lại media mới, kiểm tra toàn bộ quality gate trước khi xuất, không xuất bản phim lỗi.';")
Path('scripts/_director_scene3_approval_chat.mjs').write_text(s,encoding='utf-8')
