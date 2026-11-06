"""Shared values and front-matter handling for every FlowGraph document."""
from __future__ import annotations

import os

import docfill as F
from docx.oxml.ns import qn

BUILD = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIAG = os.path.join(BUILD, 'diagrams')
SCREENS = os.path.join(BUILD, 'screens')

PROJECT = 'FlowGraph Extension'
ACRONYM = 'FGE'
VERSION = '0.1.4 (draft)'
DOC_DATE = '05/11/2026'
START = '08/2026'
END = '[Enter]'  # project still in progress; user fills planned end date


def d(name):
    return os.path.join(DIAG, name)


def s(name):
    return os.path.join(SCREENS, name)


def L(lang, vi, en):
    return vi if lang == 'vi' else en


def cover_replace(lang, extra=None):
    r = {
        '[Project title]': PROJECT,
        '[PROJECT TITLE]': PROJECT.upper(),
        '[Version]': VERSION,
        '[Date]': DOC_DATE,
        '[MM/YYYY]': '11/2026',
        # body footers: the course template names another instructor; use the
        # team's mentor as on the front matter (C1SE.61 Project Plan)
        'Instructor: MSc. Nguyen Dang Quang Huy': 'Mentor: MSc. Tinh, Le Van',
    }
    if extra:
        r.update(extra)
    return r


def fix_footer(correct_name, wrong_names):
    """Template footers carry copy-paste document names; point them at this document."""
    return {w: correct_name for w in wrong_names}


def _find_table(doc, first_cell_prefixes):
    for t in doc.element.body.iter(F.W_TBL):
        tr = t.find(qn('w:tr'))
        if tr is None:
            continue
        tc = tr.find(qn('w:tc'))
        if tc is None:
            continue
        txt = ''.join(x.text or '' for x in tc.iter(F.W_T)).strip()
        if any(txt.startswith(p) for p in first_cell_prefixes):
            return t
    return None


def front_post(lang, doc_title, file_name, period=None, revisions=None):
    """Replace the template front matter with the team's Capstone front matter
    (cover, project information, document name, approvals, history)."""
    from specs import front

    def post(doc, ctx):
        front.apply(doc, ctx, file_name)
        front.tidy_header_footer(doc, ctx)
    return post


def legacy_front_post(lang, doc_title, file_name, period=None, revisions=None):
    """Old behaviour: fill the template's own PROJECT INFORMATION / DOCUMENT NAME tables."""
    def post(doc, ctx):
        pi = _find_table(doc, ('Project Acronym', 'Project Acroname'))
        if pi is not None:
            trs = pi.findall(qn('w:tr'))
            F.set_cell(F.tc_list(trs[0])[1], ACRONYM)
            F.set_cell(F.tc_list(trs[1])[1], PROJECT + L(lang,
                       ' – Trình dựng workflow trực quan cho Google Flow',
                       ' – Visual Workflow Builder for Google Flow'))
            tcs = F.tc_list(trs[2])
            F.set_cell(tcs[1], START)
            # end date left as placeholder: project not finished
        dn = _find_table(doc, ('Document Title',))
        if dn is not None:
            trs = dn.findall(qn('w:tr'))
            F.set_cell(F.tc_list(trs[0])[1], doc_title)
            F.set_cell(F.tc_list(trs[1])[1], period or L(lang, '08/2026 – nay (đang phát triển)',
                                                          '08/2026 – present (in development)'))
            tcs = F.tc_list(trs[4])
            F.set_cell(tcs[1], DOC_DATE)
            if len(tcs) >= 4:
                lab = ''.join(x.text or '' for x in tcs[2].iter(F.W_T)).strip()
                if lab in ('[Enter]',):
                    F.set_cell(tcs[2], 'File name')
                F.set_cell(tcs[3], file_name)
        rh = _find_table(doc, ('Version',))
        if rh is not None and revisions:
            F.fill_table(rh, revisions)
    return post


def chain(*posts):
    def run(doc, ctx):
        for p in posts:
            if p:
                p(doc, ctx)
    return run


TEXT_KINDS = ('p', 'b', 'bb', 'h', 'cap', 'code')


def pick(v, lang):
    if isinstance(v, tuple) and len(v) == 2 and all(isinstance(x, str) for x in v):
        return v[0] if lang == 'vi' else v[1]
    return v


def pick_rows(rows, lang):
    return [[pick(c, lang) for c in r] if r is not None else None for r in rows]


def resolve_items(items, lang):
    out = []
    for it in items:
        k = it[0]
        if k in TEXT_KINDS:
            out.append((k, pick(it[1], lang)))
        elif k == 'table':
            opts = dict(it[2]) if len(it) > 2 else {}
            if 'header' in opts:
                opts['header'] = [pick(c, lang) for c in opts['header']]
            out.append(('table', pick_rows(it[1], lang), opts))
        elif k == 'table_rows':
            out.append(('table_rows', pick_rows(it[1], lang)) + (tuple(it[2:]) if len(it) > 2 else (0,)))
        elif k == 'table_cells':
            out.append(('table_cells', {kk: pick(vv, lang) for kk, vv in it[1].items()}))
        elif k == 'header':
            out.append(('header', [pick(c, lang) for c in it[1]]) + tuple(it[2:]))
        elif k == 'img':
            out.append(it)
        elif k == 'ps':  # several paragraphs of one kind: ('ps', kind, [texts])
            for t in it[2]:
                out.append((it[1], pick(t, lang)))
        else:
            out.append(it)
    return out


def sections(lang, secs):
    """secs: list of dicts {h, vi?, items, nth?, until?} -> docfill section specs."""
    out = []
    for s_ in secs:
        d_ = {'h': s_['h'], 'nth': s_.get('nth', 0)}
        if s_.get('until'):
            d_['until'] = s_['until']
        if lang == 'vi' and s_.get('vi'):
            d_['rename'] = s_['vi']
        elif lang == 'en' and s_.get('en'):
            d_['rename'] = s_['en']
        if 'items' in s_:
            d_['items'] = resolve_items(s_['items'], lang)
        out.append(d_)
    return out


STATUS_NOTE = {
    'vi': ('Lưu ý trạng thái: FlowGraph đang trong giai đoạn phát triển, chưa hoàn thiện. '
           'Tài liệu phân biệt rõ chức năng đã kiểm chứng (RUNTIME_VERIFIED), '
           'chức năng một phần (RUNTIME_PARTIAL / thử nghiệm) và chức năng dự kiến.'),
    'en': ('Status note: FlowGraph is still under development and is not yet complete. '
           'This document distinguishes verified capabilities (RUNTIME_VERIFIED), '
           'partial/experimental capabilities (RUNTIME_PARTIAL) and planned capabilities.'),
}


def keep_captions(doc, ctx, prefixes=('Hình ', 'Figure ')):
    """Keep a figure title on the same page as the picture right after it."""
    for p in doc.element.body.iter(F.W_P):
        txt = F.ptext(p).strip()
        if not txt.startswith(prefixes):
            continue
        nxt = p.getnext()
        if nxt is None or nxt.tag != F.W_P or not F.has_drawing(nxt):
            continue
        pPr = p.find(qn('w:pPr'))
        if pPr is None:
            pPr = p.makeelement(qn('w:pPr'), {})
            p.insert(0, pPr)
        if pPr.find(qn('w:keepNext')) is None:
            kn = pPr.makeelement(qn('w:keepNext'), {})
            ps = pPr.find(qn('w:pStyle'))
            if ps is not None:
                ps.addnext(kn)
            else:
                pPr.insert(0, kn)


def clean_drawing_placeholders(doc, ctx):
    """Some template pictures share a paragraph with '[Enter …]' text or a list number;
    keep only the picture."""
    import re as _re
    for p in doc.element.body.iter(F.W_P):
        if not F.has_drawing(p):
            continue
        if not _re.search(r'\[(Enter|Insert)', F.ptext(p)):
            continue
        for r in list(p.findall(F.W_R)):
            if r.find('.//' + qn('w:drawing')) is None and r.find('.//' + qn('w:pict')) is None:
                p.remove(r)
        pPr = p.find(qn('w:pPr'))
        if pPr is not None:
            for n in pPr.findall(qn('w:numPr')):
                pPr.remove(n)
