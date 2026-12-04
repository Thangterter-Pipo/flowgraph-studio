"""Chrome native messaging host. Only YouTube video IDs; no arbitrary command, path or shell input."""
import base64
import fractions
import json
import math
import pathlib
import re
import struct
import subprocess
import sys
import tempfile
import urllib.parse

MAX_MSG_BYTES = 1024 * 1024
MAX_DURATION_SEC = 180.0
MIN_SHOT_SEC = 1.0
MAX_SHOT_SEC = 8.0
DEFAULT_MAX_SHOTS = 24
MAX_KEYFRAME_BYTES = 300 * 1024
MAX_KEYFRAME_B64_LEN = 599_000
VIDEO_ID_RE = re.compile(r'^[A-Za-z0-9_-]{11}$')
PTS_TIME_RE = re.compile(r'pts_time:([0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)')
VTT_CUE_RE = re.compile(
    r'^(?:(\d+):)?(\d{2}):(\d{2})[.,](\d{3})\s*-->\s*(?:(\d+):)?(\d{2}):(\d{2})[.,](\d{3})'
)
TAG_RE = re.compile(r'<[^>]+>')


class RemakeHostError(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def read():
    h = sys.stdin.buffer.read(4)
    if not h:
        return None
    n = struct.unpack('<I', h)[0]
    if not 0 < n <= MAX_MSG_BYTES:
        raise RemakeHostError('PROTOCOL', 'Invalid message size.')
    raw = sys.stdin.buffer.read(n)
    if len(raw) != n:
        raise RemakeHostError('PROTOCOL', 'Truncated native message.')
    return json.loads(raw)


def send(x):
    b = json.dumps(x, separators=(',', ':')).encode()
    sys.stdout.buffer.write(struct.pack('<I', len(b)) + b)
    sys.stdout.buffer.flush()


def run_cmd(args, timeout=90):
    try:
        return subprocess.run(
            args,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding='utf-8',
            errors='replace',
            timeout=timeout,
            creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0),
        )
    except subprocess.TimeoutExpired as exc:
        raise RemakeHostError('TIMEOUT', 'Subprocess execution timed out.') from exc


def parse_video_id(url: object) -> str | None:
    if not isinstance(url, str):
        return None
    trimmed = url.strip()
    if not trimmed or any(ch.isspace() or ord(ch) < 32 for ch in trimmed):
        return None
    try:
        parsed = urllib.parse.urlsplit(trimmed)
    except Exception:
        return None
    if parsed.scheme != 'https' or parsed.username or parsed.password or parsed.port is not None:
        return None
    host = (parsed.hostname or '').lower()
    if host == 'youtu.be':
        m = re.fullmatch(r'/([A-Za-z0-9_-]{11})/?', parsed.path)
        return m.group(1) if m and VIDEO_ID_RE.fullmatch(m.group(1)) else None
    if host in ('youtube.com', 'www.youtube.com', 'm.youtube.com'):
        if parsed.path == '/watch':
            m = re.search(r'(?:^|&)v=([^&#]*)', parsed.query)
            if not m:
                return None
            vid = m.group(1)
            return vid if VIDEO_ID_RE.fullmatch(vid) else None
        m = re.fullmatch(r'/shorts/([A-Za-z0-9_-]{11})/?', parsed.path)
        return m.group(1) if m and VIDEO_ID_RE.fullmatch(m.group(1)) else None
    return None


def parse_scene_times(showinfo_stderr: str) -> list[float]:
    if not showinfo_stderr:
        return []
    times: list[float] = []
    for match in PTS_TIME_RE.finditer(showinfo_stderr):
        try:
            val = float(match.group(1))
        except ValueError:
            continue
        if math.isfinite(val) and val >= 0.0:
            times.append(val)
    return sorted(times)


def build_shots(
    cut_times: list[float],
    duration: float,
    min_len: float = MIN_SHOT_SEC,
    max_len: float = MAX_SHOT_SEC,
    max_shots: int = DEFAULT_MAX_SHOTS,
) -> list[tuple[float, float]]:
    if not math.isfinite(duration) or duration <= 0:
        raise RemakeHostError('PROBE_FAILED', 'Invalid media duration.')
    if max_shots < 1:
        raise RemakeHostError('PROTOCOL', 'Invalid maxShots.')

    valid_cuts: list[float] = []
    for t in sorted(cut_times):
        if math.isfinite(t) and 1e-6 < t < duration - 1e-6:
            if not valid_cuts or t - valid_cuts[-1] > 1e-6:
                valid_cuts.append(float(t))

    points = [0.0, *valid_cuts, float(duration)]
    segs: list[tuple[float, float]] = [(points[i], points[i + 1]) for i in range(len(points) - 1)]

    # Merge shots shorter than min_len into previous shot (or next for index 0).
    while len(segs) > 1:
        short_idx = next((i for i, (s, e) in enumerate(segs) if (e - s) < min_len - 1e-9), None)
        if short_idx is None:
            break
        if short_idx == 0:
            merged = (segs[0][0], segs[1][1])
            segs[0:2] = [merged]
        else:
            merged = (segs[short_idx - 1][0], segs[short_idx][1])
            segs[short_idx - 1 : short_idx + 1] = [merged]

    # Split shots longer than max_len into equal segments <= max_len.
    split_segs: list[tuple[float, float]] = []
    for s, e in segs:
        seg_len = e - s
        if seg_len > max_len + 1e-9:
            parts = int(math.ceil(seg_len / max_len))
            step = seg_len / parts
            for k in range(parts):
                sub_s = s if k == 0 else s + k * step
                sub_e = e if k == parts - 1 else s + (k + 1) * step
                split_segs.append((sub_s, sub_e))
        else:
            split_segs.append((s, e))
    segs = split_segs

    # Cap total shots at max_shots by merging the shortest valid adjacent pair first.
    while len(segs) > max_shots:
        best_idx = None
        best_len = float('inf')
        for i in range(len(segs) - 1):
            pair_len = segs[i + 1][1] - segs[i][0]
            if pair_len <= max_len + 1e-9 and pair_len < best_len:
                best_len = pair_len
                best_idx = i
        if best_idx is None:
            # If total duration fits within max_shots * max_len, rebalance uniformly so every shot stays <= max_len.
            if duration <= max_shots * max_len + 1e-9:
                step = duration / max_shots
                segs = [
                    (0.0 if k == 0 else k * step, duration if k == max_shots - 1 else (k + 1) * step)
                    for k in range(max_shots)
                ]
                break
            best_idx = min(range(len(segs) - 1), key=lambda i: segs[i + 1][1] - segs[i][0])
        merged = (segs[best_idx][0], segs[best_idx + 1][1])
        segs[best_idx : best_idx + 2] = [merged]

    rounded: list[tuple[float, float]] = []
    for i, (s, e) in enumerate(segs):
        rs = 0.0 if i == 0 else rounded[-1][1]
        re_val = round(duration, 3) if i == len(segs) - 1 else round(e, 3)
        if re_val <= rs:
            re_val = round(min(duration, rs + 0.001), 3)
        rounded.append((rs, re_val))
    return rounded


def _vtt_time_to_sec(h: str | None, m: str, s: str, ms: str) -> float:
    hours = int(h) if h else 0
    return hours * 3600 + int(m) * 60 + int(s) + int(ms) / 1000.0


def parse_vtt(text: str) -> list[tuple[float, float, str]]:
    if not text:
        return []
    cues: list[tuple[float, float, str]] = []
    lines = text.replace('\r\n', '\n').replace('\r', '\n').split('\n')
    i = 0
    while i < len(lines):
        line = lines[i].strip()
        m = VTT_CUE_RE.match(line)
        if not m:
            i += 1
            continue
        start = _vtt_time_to_sec(m.group(1), m.group(2), m.group(3), m.group(4))
        end = _vtt_time_to_sec(m.group(5), m.group(6), m.group(7), m.group(8))
        i += 1
        cue_lines: list[str] = []
        while i < len(lines) and lines[i].strip() != '':
            cleaned = TAG_RE.sub('', lines[i]).strip()
            cleaned = re.sub(r'\s+', ' ', cleaned)
            if cleaned:
                cue_lines.append(cleaned)
            i += 1
        body = ' '.join(cue_lines).strip()
        body = re.sub(r'\s+', ' ', body)
        if body and end > start:
            if cues and cues[-1][2] == body:
                prev_s, prev_e, prev_t = cues[-1]
                cues[-1] = (prev_s, max(prev_e, end), prev_t)
            else:
                cues.append((start, end, body))
    return cues


def load_tool_config(config_path: str) -> dict[str, str]:
    cfg_file = pathlib.Path(config_path)
    if not cfg_file.is_file():
        raise RemakeHostError('PROTOCOL', 'Host configuration file is missing.')
    try:
        data = json.loads(cfg_file.read_text(encoding='utf-8'))
    except Exception as exc:
        raise RemakeHostError('PROTOCOL', 'Invalid host configuration.') from exc
    tools: dict[str, str] = {}
    for key in ('yt_dlp', 'ffmpeg', 'ffprobe'):
        val = data.get(key)
        if not isinstance(val, str) or not val or not pathlib.Path(val).is_file():
            raise RemakeHostError('PROTOCOL', f'Missing configured executable: {key}.')
        tools[key] = val
    node_val = data.get('node')
    if isinstance(node_val, str) and node_val and pathlib.Path(node_val).is_file():
        tools['node'] = node_val
    return tools


def ytdlp_base(tools: dict[str, str]) -> list[str]:
    base = [
        tools['yt_dlp'],
        '--ignore-config',
        '--no-playlist',
        '--no-update',
        '--ffmpeg-location',
        str(pathlib.Path(tools['ffmpeg']).parent),
    ]
    if tools.get('node'):
        base += ['--js-runtimes', 'node:' + tools['node']]
    return base


def precheck_metadata(tools: dict[str, str], canonical_url: str) -> tuple[float | None, str]:
    proc = run_cmd(
        ytdlp_base(tools)
        + [
            '--skip-download',
            '--print',
            '%(duration)s|%(title)s|%(is_live)s',
            canonical_url,
        ],
        timeout=60,
    )
    if proc.returncode != 0:
        raise RemakeHostError('DOWNLOAD_FAILED', 'Unable to fetch video metadata.')
    lines = [ln.strip() for ln in proc.stdout.splitlines() if ln.strip()]
    if not lines:
        raise RemakeHostError('DOWNLOAD_FAILED', 'Empty metadata response.')
    dur_str, _, rest = lines[-1].partition('|')
    title, _, live_str = rest.rpartition('|')
    if live_str.strip().lower() in ('true', '1'):
        raise RemakeHostError('LIVE_NOT_SUPPORTED', 'Livestream videos are not supported.')
    duration: float | None = None
    if dur_str.strip() not in ('', 'NA', 'None'):
        try:
            duration = float(dur_str.strip())
        except ValueError:
            duration = None
    if duration is not None and duration > MAX_DURATION_SEC:
        raise RemakeHostError('DURATION_LIMIT', 'Video duration exceeds 180 seconds.')
    return duration, title.strip()[:200]


def probe_video(ffprobe: str, src_path: pathlib.Path) -> tuple[float, int, int, float]:
    proc = run_cmd(
        [ffprobe, '-v', 'error', '-show_streams', '-show_format', '-of', 'json', str(src_path)],
        timeout=30,
    )
    if proc.returncode != 0:
        raise RemakeHostError('PROBE_FAILED', 'Failed to inspect downloaded media.')
    try:
        info = json.loads(proc.stdout)
        v_streams = [s for s in info.get('streams', []) if s.get('codec_type') == 'video']
        if not v_streams:
            raise ValueError('missing video stream')
        v = v_streams[0]
        duration = float(info['format']['duration'])
        width = int(v['width'])
        height = int(v['height'])
        fps = float(fractions.Fraction(v['r_frame_rate']))
    except Exception as exc:
        raise RemakeHostError('PROBE_FAILED', 'Malformed video stream metadata.') from exc
    if not math.isfinite(duration) or duration <= 0:
        raise RemakeHostError('PROBE_FAILED', 'Invalid video duration.')
    if duration > MAX_DURATION_SEC + 0.5:
        raise RemakeHostError('DURATION_LIMIT', 'Downloaded video exceeds 180 seconds.')
    if width <= 0 or height <= 0 or not math.isfinite(fps) or fps <= 0:
        raise RemakeHostError('PROBE_FAILED', 'Invalid video dimensions or fps.')
    return duration, width, height, round(fps, 3)


def extract_keyframe_b64(ffmpeg: str, src_path: pathlib.Path, mid_sec: float, out_path: pathlib.Path) -> str:
    for q in ('5', '10', '16'):
        proc = run_cmd(
            [
                ffmpeg,
                '-nostdin',
                '-v',
                'error',
                '-ss',
                f'{mid_sec:.3f}',
                '-i',
                str(src_path),
                '-frames:v',
                '1',
                '-vf',
                'scale=640:-2',
                '-q:v',
                q,
                '-y',
                str(out_path),
            ],
            timeout=30,
        )
        if proc.returncode != 0 or not out_path.is_file():
            raise RemakeHostError('KEYFRAME_FAILED', 'Failed to extract shot keyframe.')
        data = out_path.read_bytes()
        if not data:
            raise RemakeHostError('KEYFRAME_FAILED', 'Extracted keyframe is empty.')
        if len(data) <= MAX_KEYFRAME_BYTES or q == '16':
            b64 = base64.b64encode(data).decode('ascii')
            if len(b64) >= MAX_KEYFRAME_B64_LEN:
                raise RemakeHostError('KEYFRAME_FAILED', 'Extracted keyframe exceeds size limit.')
            return b64
    raise RemakeHostError('KEYFRAME_FAILED', 'Failed to encode keyframe within size budget.')


def main() -> None:
    if len(sys.argv) < 2:
        raise RemakeHostError('PROTOCOL', 'Missing host config argument.')
    tools = load_tool_config(sys.argv[1])

    start = read()
    if not isinstance(start, dict) or start.get('op') != 'analyze':
        raise RemakeHostError('PROTOCOL', 'Expected analyze operation.')
    video_id = parse_video_id(start.get('url'))
    if not video_id:
        raise RemakeHostError('INVALID_URL', 'Invalid or unsupported YouTube URL.')
    max_shots = start.get('maxShots', DEFAULT_MAX_SHOTS)
    if type(max_shots) is not int or not 1 <= max_shots <= DEFAULT_MAX_SHOTS:
        raise RemakeHostError('PROTOCOL', 'maxShots must be an integer between 1 and 24.')

    canonical_url = f'https://www.youtube.com/watch?v={video_id}'
    _, title = precheck_metadata(tools, canonical_url)

    with tempfile.TemporaryDirectory(prefix='flowgraph-remake-') as tmp:
        root = pathlib.Path(tmp)
        dl = run_cmd(
            ytdlp_base(tools)
            + [
                '-f',
                'bv*[height<=720][ext=mp4]/b[height<=720][ext=mp4]/b[height<=720]',
                '--merge-output-format',
                'mp4',
                '-o',
                str(root / 'source.%(ext)s'),
                canonical_url,
            ],
            timeout=240,
        )
        if dl.returncode != 0:
            raise RemakeHostError('DOWNLOAD_FAILED', 'Failed to download video from YouTube.')
        candidates = [
            p for p in sorted(root.glob('source.*')) if p.is_file() and p.suffix not in ('.part', '.ytdl') and p.stat().st_size > 0
        ]
        if not candidates:
            raise RemakeHostError('DOWNLOAD_FAILED', 'Downloaded media file was not produced.')
        src_path = candidates[0]

        # Best-effort subtitles download; failure never aborts video breakdown.
        cues: list[tuple[float, float, str]] = []
        try:
            run_cmd(
                ytdlp_base(tools)
                + [
                    '--skip-download',
                    '--write-subs',
                    '--write-auto-subs',
                    '--sub-langs',
                    'vi.*,en.*',
                    '--sub-format',
                    'vtt',
                    '-o',
                    str(root / 'subs'),
                    canonical_url,
                ],
                timeout=60,
            )
            vtt_files = sorted(root.glob('subs*.vtt'))
            if vtt_files:
                preferred_vtt = next((p for p in vtt_files if '.vi.' in p.name), vtt_files[0])
                cues = parse_vtt(preferred_vtt.read_text(encoding='utf-8', errors='replace'))
        except Exception:
            cues = []

        duration, width, height, fps = probe_video(tools['ffprobe'], src_path)

        scene_proc = run_cmd(
            [
                tools['ffmpeg'],
                '-nostdin',
                '-hide_banner',
                '-i',
                str(src_path),
                '-vf',
                "select='gt(scene,0.3)',showinfo",
                '-an',
                '-f',
                'null',
                '-',
            ],
            timeout=180,
        )
        if scene_proc.returncode != 0:
            raise RemakeHostError('SCENE_FAILED', 'Scene cut detection failed.')

        cut_times = parse_scene_times(scene_proc.stderr)
        shots = build_shots(cut_times, duration, MIN_SHOT_SEC, MAX_SHOT_SEC, max_shots)

        send(
            {
                'op': 'meta',
                'videoId': video_id,
                'title': title[:200],
                'duration': round(duration, 3),
                'width': width,
                'height': height,
                'fps': fps,
                'shotCount': len(shots),
            }
        )

        for idx, (shot_start, shot_end) in enumerate(shots):
            mid = (shot_start + shot_end) / 2.0
            jpg_path = root / f'shot_{idx}.jpg'
            keyframe_b64 = extract_keyframe_b64(tools['ffmpeg'], src_path, mid, jpg_path)
            transcript_parts: list[str] = []
            for cs, ce, text in cues:
                if ce > shot_start and cs < shot_end:
                    if not transcript_parts or transcript_parts[-1] != text:
                        transcript_parts.append(text)
            transcript = ' '.join(transcript_parts).strip()[:400]
            send(
                {
                    'op': 'shot',
                    'index': idx,
                    'start': shot_start,
                    'end': shot_end,
                    'duration': round(shot_end - shot_start, 3),
                    'transcript': transcript,
                    'keyframe': keyframe_b64,
                }
            )

        send({'op': 'done'})


if __name__ == '__main__':
    try:
        main()
    except RemakeHostError as err:
        send({'op': 'error', 'code': err.code, 'message': err.message})
    except Exception:
        send({'op': 'error', 'code': 'REMAKE_FAILED', 'message': 'Unexpected native host failure.'})
