"""Fill the 'Giu_Nguyen_Style_Goc' DOCX templates without touching their styles.

Strategy
- Cover/front-matter placeholders are replaced run-aware (formatting kept).
- Tables are filled per <w:tc> (merged cells respected); data rows are cloned or
  removed to fit the content; header rows stay untouched.
- Body sections (heading -> next heading) are rebuilt: template placeholder
  paragraphs are removed and new paragraphs are cloned from the section's own
  prototype paragraphs (normal / bullet / bold label), so paragraph and run
  formatting, numbering definitions and styles come from the template itself.
- Tables and drawings inside a section are kept as positional anchors.
- Images are swapped by adding a new image part; width is kept, height follows
  the new aspect ratio (capped).
"""
from __future__ import annotations

import copy
import os
import re
from typing import Any

import docx
from docx.oxml.ns import qn
from docx.shared import Emu
from PIL import Image

W_P, W_TBL, W_R, W_T = qn('w:p'), qn('w:tbl'), qn('w:r'), qn('w:t')

PLACEHOLDER_RE = re.compile(r'^\s*\[(Enter|Insert)[^\]]*\]\s*$')


# ----------------------------------------------------------------- helpers
def ptext(p) -> str:
    return ''.join(t.text or '' for t in p.iter(W_T))


def has_drawing(p) -> bool:
    return p.find('.//' + qn('w:drawing')) is not None or p.find('.//' + qn('w:pict')) is not None


def is_sticky(p) -> bool:
    """Paragraphs that must never be deleted (section/page breaks)."""
    pPr = p.find(qn('w:pPr'))
    if pPr is not None and pPr.find(qn('w:sectPr')) is not None:
        return True
    for br in p.iter(qn('w:br')):
        if br.get(qn('w:type')) == 'page':
            return True
    if pPr is not None and pPr.find(qn('w:pageBreakBefore')) is not None:
        return True
    return False


def pstyle(p) -> str:
    pPr = p.find(qn('w:pPr'))
    if pPr is None:
        return ''
    s = pPr.find(qn('w:pStyle'))
    return s.get(qn('w:val')) if s is not None else ''


def numid(p):
    pPr = p.find(qn('w:pPr'))
    if pPr is None:
        return None
    n = pPr.find(qn('w:numPr'))
    if n is None:
        return None
    i = n.find(qn('w:numId'))
    return i.get(qn('w:val')) if i is not None else None


def first_run_bold(p) -> bool:
    for r in p.findall(W_R):
        if ''.join(t.text or '' for t in r.findall(W_T)).strip():
            rp = r.find(qn('w:rPr'))
            if rp is None:
                return False
            b = rp.find(qn('w:b'))
            return b is not None and b.get(qn('w:val')) not in ('0', 'false')
    return False


def is_heading(p) -> bool:
    s = pstyle(p).lower()
    return s.startswith('heading') or s in ('1', '2', '3', '4')


def set_par_text(p, text: str, bold: bool | None = None, markup: bool = False):
    """Replace all text of paragraph p with `text`, keeping the first text run's rPr.
    Supports **bold** segments inside text."""
    runs = [r for r in p.findall(W_R)]
    proto = None
    for r in runs:
        if r.find(W_T) is not None:
            proto = r
            break
    if proto is None and runs:
        proto = runs[0]
    rpr = None
    if proto is not None and proto.find(qn('w:rPr')) is not None:
        rpr = copy.deepcopy(proto.find(qn('w:rPr')))
    elif p.find(qn('w:pPr')) is not None and p.find(qn('w:pPr')).find(qn('w:rPr')) is not None:
        rpr = copy.deepcopy(p.find(qn('w:pPr')).find(qn('w:rPr')))
        for bad in ('w:rStyle',):
            pass
    # remove everything except pPr (keep bookmarks out; they are harmless to drop)
    for ch in list(p):
        if ch.tag != qn('w:pPr'):
            p.remove(ch)
    segments = split_bold(text)
    for seg_text, seg_bold in segments:
        r = p.makeelement(W_R, {})
        if rpr is not None:
            rp = copy.deepcopy(rpr)
            r.append(rp)
        else:
            rp = None
        want = seg_bold if bold is None else (bold or seg_bold)
        explicit = bold is not None or seg_bold or markup or '**' in text
        if explicit:
            if rp is None:
                rp = r.makeelement(qn('w:rPr'), {})
                r.insert(0, rp)
            for tag in ('w:b', 'w:bCs'):
                e = rp.find(qn(tag))
                if e is not None:
                    rp.remove(e)
            if want:
                # w:b must come early in rPr: insert after rStyle/rFonts if present
                b = rp.makeelement(qn('w:b'), {})
                idx = 0
                for i, ch in enumerate(rp):
                    if ch.tag in (qn('w:rStyle'), qn('w:rFonts')):
                        idx = i + 1
                rp.insert(idx, b)
        lines = seg_text.split('\n')
        for li, line in enumerate(lines):
            if li:
                r.append(r.makeelement(qn('w:br'), {}))
            t = r.makeelement(W_T, {})
            t.text = line
            t.set('{http://www.w3.org/XML/1998/namespace}space', 'preserve')
            r.append(t)
        p.append(r)


def split_bold(text: str):
    out = []
    parts = re.split(r'(\*\*[^*]+\*\*)', text)
    for part in parts:
        if not part:
            continue
        if part.startswith('**') and part.endswith('**'):
            out.append((part[2:-2], True))
        else:
            out.append((part, False))
    return out or [('', False)]


def replace_in_par(p, old: str, new: str) -> bool:
    """Run-aware replacement keeping formatting of the run where `old` starts."""
    ts = list(p.iter(W_T))
    full = ''.join(t.text or '' for t in ts)
    if old not in full:
        return False
    while old in full:
        start = full.index(old)
        end = start + len(old)
        pos = 0
        first = True
        for t in ts:
            s = t.text or ''
            a, b = pos, pos + len(s)
            pos = b
            if b <= start or a >= end:
                continue
            ls, le = max(start, a) - a, min(end, b) - a
            if first:
                t.text = s[:ls] + new + s[le:]
                first = False
            else:
                t.text = s[:ls] + s[le:]
            t.set('{http://www.w3.org/XML/1998/namespace}space', 'preserve')
        full = ''.join(t.text or '' for t in ts)
    return True


# ----------------------------------------------------------------- tables
def tc_list(tr):
    return tr.findall(qn('w:tc'))


def set_cell(tc, text: str, plain: bool = False):
    """plain=True forces non-bold text (unless **markup** is used)."""
    text = '' if text is None else str(text)
    ps = tc.findall(W_P)
    # prefer a non-bold paragraph as prototype; bold lines use **markup**
    proto = ps[0]
    if len(ps) > 1 and first_run_bold(ps[0]):
        for cand in ps[1:]:
            if ptext(cand).strip() and not first_run_bold(cand):
                proto = cand
                break
    for extra in ps:
        if extra is not proto:
            tc.remove(extra)
    lines = text.split('\n')
    mk = '**' in text or plain  # explicit bold on/off for every line
    tmpl = copy.deepcopy(proto)
    set_par_text(proto, lines[0], markup=mk)
    last = proto
    for line in lines[1:]:
        np_ = copy.deepcopy(tmpl)
        set_par_text(np_, line, markup=mk)
        last.addnext(np_)
        last = np_


def fill_table(tbl, rows: list[list[str]], header_rows: int = 1, proto_row: int | None = None,
               plain: bool = True):
    trs = tbl.findall(qn('w:tr'))
    data = trs[header_rows:]
    if not data:
        raise ValueError('table has no data rows')
    proto = data[proto_row] if proto_row is not None else data[-1]
    proto_copy = copy.deepcopy(proto)
    # ensure enough rows
    while len(data) < len(rows):
        nr = copy.deepcopy(proto_copy)
        data[-1].addnext(nr)
        data.append(nr)
    for extra in data[len(rows):]:
        tbl.remove(extra)
    data = data[:len(rows)]
    for tr, vals in zip(data, rows):
        tcs = tc_list(tr)
        # if prototype row was cloned from a vMerge row, clear vMerge continuation marks
        for i, tc in enumerate(tcs):
            set_cell(tc, vals[i] if i < len(vals) else '', plain=plain)


def fill_table_cells(tbl, cells: dict):
    """cells: {(row, tc_index): text} on the existing structure (no row changes)."""
    trs = tbl.findall(qn('w:tr'))
    for (r, c), text in cells.items():
        set_cell(tc_list(trs[r])[c], text)


def fill_rows_exact(tbl, rows: list[list[str]], start: int = 0, plain_from: int | None = None):
    """Write per-tc values row by row starting at `start`, no row add/remove.
    plain_from: cells at index >= plain_from are written non-bold unless **marked**."""
    trs = tbl.findall(qn('w:tr'))
    for i, vals in enumerate(rows):
        if vals is None:
            continue
        tcs = tc_list(trs[start + i])
        for j, tc in enumerate(tcs):
            if j < len(vals) and vals[j] is not None:
                set_cell(tc, vals[j], plain=plain_from is not None and j >= plain_from)


def set_header(tbl, labels: list[str | None], row: int = 0):
    tr = tbl.findall(qn('w:tr'))[row]
    for tc, lab in zip(tc_list(tr), labels):
        if lab is not None:
            set_cell(tc, lab)


# ----------------------------------------------------------------- images
MAX_H_IN = 8.6


def replace_drawing(doc, p, image_path: str, max_h_in: float = MAX_H_IN, width_in: float | None = None):
    blip = p.find('.//' + qn('a:blip'))
    if blip is None:
        raise ValueError('no blip in paragraph')
    rid, _ = doc.part.get_or_add_image(image_path)
    blip.set(qn('r:embed'), rid)
    for attr in (qn('r:link'),):
        if blip.get(attr):
            del blip.attrib[attr]
    with Image.open(image_path) as im:
        w_px, h_px = im.size
    holder = blip
    while holder is not None and holder.tag not in (qn('wp:inline'), qn('wp:anchor')):
        holder = holder.getparent()
    ext = holder.find(qn('wp:extent'))
    cx = int(ext.get('cx'))
    if width_in:
        cx = int(width_in * 914400)
    cy = int(cx * h_px / w_px)
    max_cy = int(max_h_in * 914400)
    if cy > max_cy:
        cy = max_cy
        cx = int(cy * w_px / h_px)
    ext.set('cx', str(cx))
    ext.set('cy', str(cy))
    for aext in holder.iter(qn('a:ext')):
        if aext.get('cx') is not None:
            aext.set('cx', str(cx))
            aext.set('cy', str(cy))
    # drop crop rectangles from the old picture
    for src in holder.iter(qn('a:srcRect')):
        src.getparent().remove(src)
        break


# ----------------------------------------------------------------- sections
class Section:
    def __init__(self, heading, blocks):
        self.heading = heading
        self.blocks = blocks  # body children between heading and next heading


def body_children(doc):
    return [c for c in doc.element.body.iterchildren() if c.tag in (W_P, W_TBL)]


def find_heading(doc, match: str, nth: int = 0, start_after=None):
    seen = 0
    passed = start_after is None
    for c in body_children(doc):
        if not passed:
            if c is start_after:
                passed = True
            continue
        if c.tag == W_P and (is_heading(c) or numid(c) is not None or True):
            t = ptext(c).strip()
            if t and (t == match or t.startswith(match)) and (is_heading(c) or _looks_heading(c)):
                if seen == nth:
                    return c
                seen += 1
    # fallback: some templates format top-level headings as Normal paragraphs
    seen = 0
    for c in body_children(doc):
        if c.tag == W_P and ptext(c).strip() == match and numid(c) is None:
            if c.getparent() is doc.element.body and seen == nth:
                return c
            seen += 1
    raise KeyError(f'heading not found: {match!r}')


def _looks_heading(p) -> bool:
    return is_heading(p) or pstyle(p) in ('Heading1', 'Heading2', 'Heading3')


def section_blocks(doc, heading, stop_at_any_heading=True, until=None):
    out = []
    started = False
    for c in body_children(doc):
        if not started:
            if c is heading:
                started = True
            continue
        if until is not None and c is until:
            break
        if c.tag == W_P and is_heading(c):
            break
        out.append(c)
    return out


def classify_protos(blocks):
    protos = {}
    for b in blocks:
        if b.tag != W_P or has_drawing(b) or is_sticky(b):
            continue
        if not ptext(b).strip() or is_heading(b) or pstyle(b).upper().startswith('TOC'):
            continue
        n = numid(b)
        bold = first_run_bold(b)
        key = ('bullet' if n else 'normal') + ('_b' if bold else '')
        protos.setdefault(key, b)
        if n:
            protos.setdefault('bullet_any', b)
        if pstyle(b) == 'Caption' or (bold and 'caption' in ptext(b).lower()):
            protos.setdefault('caption', b)
    return protos


def pick_proto(protos, kind, fallback_doc_protos):
    primary, secondary = {
        'p': (['normal'], ['normal_b', 'bullet', 'bullet_b']),
        'b': (['bullet', 'bullet_b'], ['normal', 'normal_b']),
        'bb': (['bullet_b'], ['bullet', 'normal_b']),
        'h': (['normal_b'], ['bullet_b', 'normal', 'bullet']),
        'cap': (['caption'], ['normal_b', 'normal']),
        'code': (['normal'], ['normal_b', 'bullet']),
    }[kind]
    for pool in (protos, fallback_doc_protos):
        for k in primary:
            if k in pool:
                return pool[k], k
    for pool in (protos, fallback_doc_protos):
        for k in secondary:
            if k in pool:
                return pool[k], k
    raise KeyError(kind)


def make_par(proto, text, kind, proto_key):
    np_ = copy.deepcopy(proto)
    # drop bookmarks / comments inside the clone
    for tag in ('w:bookmarkStart', 'w:bookmarkEnd', 'w:commentRangeStart', 'w:commentRangeEnd'):
        for e in list(np_.iter(qn(tag))):
            e.getparent().remove(e)
    # cloned body text must never become a TOC entry
    pPr0 = np_.find(qn('w:pPr'))
    if pPr0 is not None:
        for ol in pPr0.findall(qn('w:outlineLvl')):
            pPr0.remove(ol)
    bold = None
    if kind == 'h':
        bold = True
    elif kind in ('p', 'b', 'code') and proto_key.endswith('_b'):
        bold = False
    set_par_text(np_, text, bold=bold)
    if kind == 'b' and numid(np_) is None:
        np_.find(qn('w:pPr'))  # bullet requested but only normal proto available
        set_par_text(np_, '• ' + text, bold=bold)
    if kind == 'p' and numid(np_) is not None:
        pPr = np_.find(qn('w:pPr'))
        n = pPr.find(qn('w:numPr'))
        pPr.remove(n)
    if kind == 'code':
        for r in np_.findall(W_R):
            rp = r.find(qn('w:rPr'))
            if rp is None:
                rp = r.makeelement(qn('w:rPr'), {})
                r.insert(0, rp)
            f = rp.find(qn('w:rFonts'))
            if f is None:
                f = rp.makeelement(qn('w:rFonts'), {})
                rp.insert(0, f)
            for a in ('w:ascii', 'w:hAnsi', 'w:cs'):
                f.set(qn(a), 'Consolas')
            for a in ('w:asciiTheme', 'w:hAnsiTheme', 'w:cstheme'):
                if f.get(qn(a)) is not None:
                    del f.attrib[qn(a)]
            sz = rp.find(qn('w:sz'))
            if sz is None:
                sz = rp.makeelement(qn('w:sz'), {})
                rp.append(sz)
            sz.set(qn('w:val'), '18')
    return np_


def rebuild_section(doc, heading, items, doc_protos, ctx, until=None):
    """items: list of tuples
       ('p'|'b'|'bb'|'h'|'cap'|'code', text)
       ('table', rows, opts)  -> consume next table anchor and fill
       ('table_cells', {(r,c):text}) / ('table_rows', rows, start)
       ('img', path[, opts])  -> consume next drawing anchor and replace
       ('skip_anchor',)       -> consume next anchor unchanged
       ('drop_anchor',)       -> delete next anchor
    """
    blocks = section_blocks(doc, heading, until=until)
    protos = classify_protos(blocks)
    anchors = [b for b in blocks if b.tag == W_TBL or (b.tag == W_P and has_drawing(b))]
    # remove text paragraphs (keep sticky, drawings, tables); keep empty paragraphs
    # that sit right before/after anchors? -> remove all empty non-sticky paragraphs
    # except one directly following a table (spacing) to preserve layout.
    for b in blocks:
        if b.tag == W_P and not has_drawing(b) and not is_sticky(b):
            txt = ptext(b).strip()
            prev = b.getprevious()
            if not txt and prev is not None and prev.tag == W_TBL:
                continue  # spacer after table
            b.getparent().remove(b)
    cursor = heading
    ai = 0
    for it in items:
        kind = it[0]
        if kind in ('p', 'b', 'bb', 'h', 'cap', 'code'):
            proto, key = pick_proto(protos, kind, doc_protos)
            np_ = make_par(proto, it[1], kind, key)
            _insert_after(cursor, np_)
            cursor = np_
        elif kind in ('table', 'table_cells', 'table_rows', 'img', 'skip_anchor', 'drop_anchor', 'header'):
            if kind == 'header':
                # set header of next table anchor without consuming
                set_header(anchors[ai], it[1], row=it[2] if len(it) > 2 else 0)
                continue
            if ai >= len(anchors):
                raise IndexError(f'no more anchors under {ptext(heading)!r} for {kind}')
            a = anchors[ai]
            ai += 1
            if kind == 'table':
                opts = it[2] if len(it) > 2 else {}
                if 'header' in opts:
                    set_header(a, opts['header'])
                fill_table(a, it[1], header_rows=opts.get('header_rows', 1), proto_row=opts.get('proto_row'))
            elif kind == 'table_cells':
                fill_table_cells(a, it[1])
            elif kind == 'table_rows':
                fill_rows_exact(a, it[1], start=it[2] if len(it) > 2 else 0,
                                plain_from=it[3] if len(it) > 3 else None)
            elif kind == 'img':
                opts = it[2] if len(it) > 2 else {}
                replace_drawing(doc, a, it[1], max_h_in=opts.get('max_h', MAX_H_IN), width_in=opts.get('width'))
            elif kind == 'drop_anchor':
                nxt = a.getnext()
                a.getparent().remove(a)
                if nxt is not None and nxt.tag == W_P and not ptext(nxt).strip() and not has_drawing(nxt) and not is_sticky(nxt):
                    nxt.getparent().remove(nxt)
                continue
            cursor = a
            # keep a spacer paragraph after table, if present
            nxt = a.getnext()
            if a.tag == W_TBL and nxt is not None and nxt.tag == W_P and not ptext(nxt).strip() and not has_drawing(nxt):
                cursor = nxt
        else:
            raise ValueError(kind)
    if ai < len(anchors):
        ctx.setdefault('warnings', []).append(
            f'{len(anchors) - ai} unused anchor(s) under {ptext(heading)!r}')


def _insert_after(cursor, el):
    cursor.addnext(el)


def doc_wide_protos(doc):
    """Prototype paragraphs from the document body only (after the first heading),
    so cover-page formatting never leaks into content."""
    kids = body_children(doc)
    start = 0
    for i, c in enumerate(kids):
        if c.tag == W_P and is_heading(c):
            start = i
            break
    return classify_protos(kids[start:])


def rename_heading(p, new_text):
    set_par_text(p, new_text)


# ----------------------------------------------------------------- driver
def build(spec: dict, template_dir: str, out_path: str):
    doc = docx.Document(os.path.join(template_dir, spec['template']))
    ctx: dict[str, Any] = {}
    # 1) global placeholder replacements (body + headers/footers)
    repl = spec.get('replace', {})
    def all_pars():
        for p in doc.element.body.iter(W_P):
            yield p
        for s in doc.sections:
            for part in (s.header, s.footer, s.first_page_header, s.first_page_footer, s.even_page_header, s.even_page_footer):
                try:
                    # accessing _element on a linked (absent) part would CREATE an empty
                    # header/footer and shift page layout; only touch existing parts
                    if part.is_linked_to_previous:
                        continue
                    for p in part._element.iter(W_P):
                        yield p
                except Exception:
                    pass
    if repl:
        for p in all_pars():
            for old, new in repl.items():
                replace_in_par(p, old, new)
    # 2) fixed tables by index (front matter etc.) -- index refers to original order
    tables = list(doc.element.body.iter(W_TBL))
    top_tables = [t for t in tables if t.getparent() is doc.element.body]
    for idx, op in spec.get('tables', {}).items():
        t = top_tables[idx]
        if op[0] == 'cells':
            fill_table_cells(t, op[1])
        elif op[0] == 'rows':
            fill_table(t, op[1], **(op[2] if len(op) > 2 else {}))
        elif op[0] == 'exact':
            fill_rows_exact(t, op[1], start=op[2] if len(op) > 2 else 0)
    # 3) sections
    dprotos = doc_wide_protos(doc)
    for sec in spec.get('sections', []):
        match = sec['h']
        h = find_heading(doc, match, nth=sec.get('nth', 0))
        until = None
        if sec.get('until'):
            until = find_any(doc, sec['until'], after=h)
        if sec.get('rename'):
            rename_heading(h, sec['rename'])
        if 'items' in sec:
            rebuild_section(doc, h, sec['items'], dprotos, ctx, until=until)
    # 4) free paragraph edits by exact original text (first occurrence after anchor)
    for old, new in spec.get('par_edits', []):
        done = False
        for p in doc.element.body.iter(W_P):
            if ptext(p).strip() == old:
                set_par_text(p, new)
                done = True
                break
        if not done:
            ctx.setdefault('warnings', []).append(f'par_edit miss: {old!r}')
    if spec.get('post'):
        spec['post'](doc, ctx)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    doc.core_properties.title = spec.get('title', doc.core_properties.title)
    doc.core_properties.author = spec.get('author', 'FlowGraph Team')
    doc.save(out_path)
    return ctx


def find_any(doc, text, after=None):
    passed = after is None
    for c in body_children(doc):
        if not passed:
            if c is after:
                passed = True
            continue
        if c.tag == W_P and ptext(c).strip().startswith(text):
            return c
    raise KeyError(text)


def leftover_placeholders(path):
    d = docx.Document(path)
    left = []
    for p in d.element.body.iter(W_P):
        t = ptext(p)
        for m in re.findall(r'\[(?:Enter|Insert)[^\]]*\]', t):
            left.append(m)
    return left
