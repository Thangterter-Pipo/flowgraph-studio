import { cp, mkdir, copyFile, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve('node_modules/@pilio/gemini-watermark-remover');
const dst = resolve('public/watermark-engine');
await mkdir(dst, { recursive: true });
await Promise.all([
  cp(resolve(root, 'dist/video-preview.html'), resolve(dst, 'video-preview.html')),
  cp(resolve(root, 'dist/video-app.js'), resolve(dst, 'video-app.js')),
  cp(resolve(root, 'dist/models'), resolve(dst, 'models'), { recursive: true }),
  cp(resolve(root, 'dist/onnxruntime'), resolve(dst, 'onnxruntime'), { recursive: true }),
  copyFile(resolve(root, 'LICENSE'), resolve(dst, 'LICENSE')),
]);

// Localized *presentation* only. Leave the original algorithm and controls intact.
const videoPage = resolve(dst, 'video-preview.html');
let html = await readFile(videoPage, 'utf8');
for (const [from, to] of [
  ['<html lang="zh-CN">', '<html lang="vi">'],
  ['Gemini 视频水印本地处理 MVP', 'FlowGraph · Xử lý watermark video Gemini'],
  ['WebCodecs + Mediabunny，文件只在浏览器内解码、逐帧处理、重新封装 MP4。', 'Xử lý video trực tiếp trên máy bằng WebCodecs + Mediabunny. Xuất kết quả MP4.'],
  ['当前范围：右下角 72px Gemini/Veo 风格水印；视频轨重编码，兼容音频轨自动透传。', 'Áp dụng cho watermark Gemini/Veo ở góc dưới bên phải. Video có thể được mã hóa lại; âm thanh được giữ khi tương thích.'],
  ['视频对比', 'So sánh video'],
  ['等待视频', 'Chờ video'],
  ['播放进度', 'Tiến độ phát'],
  ['播放', 'Phát'],
  ['处理设置', 'Cài đặt xử lý'],
  ['选择文件', 'Chọn file'],
  ['视频会在本页处理，图片会回到单图对比页。10 秒 1080p MP4 样例最适合当前 MVP。', 'Chọn video MP4/WebM đã tải. Tất cả thao tác diễn ra cục bộ trên máy.'],
  ['批量队列', 'Danh sách xử lý'],
  ['自动处理', 'Xử lý tự động'],
  ['AI 自动处理', 'Xử lý bằng AI'],
  ['选择视频后自动检测水印，导出时使用本地 AI 模型清理。', 'Tự động phát hiện watermark và xử lý bằng mô hình AI trên máy.'],
  ['处理进度', 'Tiến độ xử lý'],
  ['检测水印', 'Phát hiện watermark'],
  ['重置', 'Đặt lại'],
  ['停止处理', 'Dừng'],
  ['自动导出无水印视频', 'Xử lý & xuất video'],
  ['下载结果', 'Tải kết quả'],
  ['视频信息', 'Thông tin video'],
  ['检测结果', 'Kết quả phát hiện'],
  ['导出会重新编码视频轨，并在 MP4 支持原音频编码时透传音频轨。', 'Video được mã hóa lại; giữ nguyên âm thanh khi MP4 hỗ trợ codec nguồn. File gốc không thay đổi.'],
]) html = html.replaceAll(from, to);
await writeFile(videoPage, html, 'utf8');
console.log('[FlowGraph] Local watermark engine assets ready:', dst);
