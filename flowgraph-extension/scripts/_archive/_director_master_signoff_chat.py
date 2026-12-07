from pathlib import Path
p=Path('scripts/_director_chat_live_e2e.mjs')
s=p.read_text(encoding='utf-8')
a="const q='Kiểm tra chất lượng toàn bộ các scene hiện tại, tự động xử lý và xuất bản master hoàn chỉnh. Nếu phải sửa hoặc tạo lại cảnh, trình phương án và yêu cầu phê duyệt credit đúng quy trình. Không xuất phim lỗi như bản hoàn chỉnh.';"
assert s.count(a)==1
s=s.replace(a,"const q='Phê duyệt nghiệm thu bản dựng hiện tại với Scene 3 đã cải thiện. Tiến hành prepare_master, verify_master và download_master ngay lập tức.';")
Path('scripts/_director_master_signoff_chat.mjs').write_text(s,encoding='utf-8')
