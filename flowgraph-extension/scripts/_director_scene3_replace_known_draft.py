from pathlib import Path
p=Path('scripts/_director_scene3_approval_chat.mjs')
s=p.read_text(encoding='utf-8')
a="if(t.value.trim())return {sent:false,reason:'existing draft'};"
assert s.count(a)==1
s=s.replace(a,"if(t.value.trim() && t.value.trim()!=='Kiểm tra chất lượng toàn bộ các scene hiện tại, tự động xử lý và xuất bản master hoàn chỉnh. Nếu phải sửa hoặc tạo lại cảnh, trình phương án và yêu cầu phê duyệt credit đúng quy trình. Không xuất phim lỗi như bản hoàn chỉnh.')return {sent:false,reason:'unrecognized draft'};")
p.write_text(s,encoding='utf-8')
