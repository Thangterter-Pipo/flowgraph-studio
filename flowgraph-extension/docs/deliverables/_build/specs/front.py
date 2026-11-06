"""Replace a template's front matter with the team's Capstone front matter.

The front matter (cover, PROJECT INFORMATION, DOCUMENT NAME, DOCUMENT APPROVALS,
DOCUMENT HISTORY) is copied from `template/front_sample.docx`, the team's approved
C1SE.61 Project Plan.  Only per-document values change: document name, date,
file name, URL label and the history row.  Everything after the front matter
(table of contents and body) stays as the course template defines it.
"""
from __future__ import annotations

import copy
import io
import os

from docx import Document
from docx.opc.constants import RELATIONSHIP_TYPE as RT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.parts.hdrftr import FooterPart
from docx.section import Section

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SAMPLE = os.path.join(HERE, 'template', 'front_sample.docx')

FRONT_DATE = 'November 5, 2026'
TNR = 'Times New Roman'

# file-name prefix -> (English document name, URL label)
DOCS = {
    '01_': ('Project Proposal Document', 'Capstone_Project_Proposal'),
    '02_': ('Project Plan Document', 'Capstone_Project_Plan'),
    '03_': ('Business Requirement Document (BRD)', 'Capstone_BRD'),
    '04_': ('Software Requirements Specification (SRS) Document', 'Capstone_SRS'),
    '05.1_': ('API Integration Plan Document', 'Capstone_API_Integration_Plan'),
    '05.2_': ('API Design & Integration Document', 'Capstone_API_Design_Integration'),
    '06_': ('Database Design & Data Mapping Document', 'Capstone_Database_Design_Data_Mapping'),
    '07_': ('User Interface Design Document', 'Capstone_UI_Design'),
    '08_': ('Security & Authorization Design Document', 'Capstone_Security_Authorization'),
    '09_': ('Test Plan Document', 'Capstone_Test_Plan'),
    '10_': ('Test Case Document', 'Capstone_Test_Case'),
}

W_P, W_TBL, W_T, W_R = qn('w:p'), qn('w:tbl'), qn('w:t'), qn('w:r')
_THEME_FONT_ATTRS = ('w:asciiTheme', 'w:hAnsiTheme', 'w:eastAsiaTheme', 'w:cstheme')
_THEME_COLOR_ATTRS = ('w:themeColor', 'w:themeShade', 'w:themeTint')
_W14 = 'http://schemas.microsoft.com/office/word/2010/wordml'


def doc_info(file_name: str):
    for prefix in sorted(DOCS, key=len, reverse=True):
        if file_name.startswith(prefix):
            return DOCS[prefix]
    raise KeyError(f'no front-matter mapping for {file_name!r}')


def _text(el) -> str:
    return ''.join(t.text or '' for t in el.iter(W_T))


def _set_text(p, text: str):
    """Put `text` in the first text run of a paragraph, keeping its formatting."""
    ts = list(p.iter(W_T))
    ts[0].text = text
    ts[0].set('{http://www.w3.org/XML/1998/namespace}space', 'preserve')
    for t in ts[1:]:
        t.text = ''


def _set_cell(tc, text: str):
    ps = tc.findall(W_P)
    for extra in ps[1:]:
        tc.remove(extra)
    _set_text(ps[0], text)


# ------------------------------------------------------------- formatting
def _bake_sample_normal(el):
    """Copied paragraphs use the sample's Normal style (TNR 13 pt, 1.5 lines,
    6 pt after).  Target templates define Normal differently, so write the
    sample's effective values onto every paragraph and run."""
    for p in el.iter(W_P):
        ppr = p.get_or_add_pPr()
        sp = ppr.get_or_add_spacing()
        for k, v in (('w:after', '120'), ('w:line', '360'), ('w:lineRule', 'auto')):
            if sp.get(qn(k)) is None:
                sp.set(qn(k), v)
        mark = ppr.find(qn('w:rPr'))
        if mark is None:
            mark = OxmlElement('w:rPr')
            ppr.append(mark)
        _bake_rpr(mark)
        for r in p.iter(W_R):
            _bake_rpr(r.get_or_add_rPr())
    for e in el.iter():
        for a in ('paraId', 'textId'):
            e.attrib.pop(f'{{{_W14}}}{a}', None)


def _bake_rpr(rpr):
    rf = rpr.get_or_add_rFonts()
    for a in _THEME_FONT_ATTRS:
        rf.attrib.pop(qn(a), None)
    for a in ('w:ascii', 'w:hAnsi', 'w:eastAsia', 'w:cs'):
        if rf.get(qn(a)) is None:
            rf.set(qn(a), TNR)
    if rpr.find(qn('w:sz')) is None:
        rpr.get_or_add_sz().set(qn('w:val'), '26')
    col = rpr.find(qn('w:color'))
    if col is not None:
        for a in _THEME_COLOR_ATTRS:
            col.attrib.pop(qn(a), None)


# ------------------------------------------------------------- front block
def _sample_block(target_doc):
    sample = Document(SAMPLE)
    kids = list(sample.element.body)
    assert _text(kids[17]).strip() == 'PROJECT INFORMATION', 'sample layout changed'
    assert _text(kids[26]).strip() == 'DOCUMENT NAME', 'sample layout changed'
    assert _text(kids[30]).strip() == 'DOCUMENT APPROVALS', 'sample layout changed'
    keep = [i for i in range(34) if i not in (19, 20, 21, 22, 23, 24, 25, 28, 29)]
    block = [copy.deepcopy(kids[i]) for i in keep]
    by_src = dict(zip(keep, block))

    # relationships: cover logo and the mentor's mailto link
    for el in block:
        for blip in el.iter(qn('a:blip')):
            rid = blip.get(qn('r:embed'))
            blob = sample.part.related_parts[rid].blob
            new_rid, _ = target_doc.part.get_or_add_image(io.BytesIO(blob))
            blip.set(qn('r:embed'), new_rid)
        for hl in el.iter(qn('w:hyperlink')):
            rid = hl.get(qn('r:id'))
            if rid:
                url = sample.part.rels[rid].target_ref
                hl.set(qn('r:id'), target_doc.part.relate_to(url, RT.HYPERLINK, is_external=True))

    # fixed page breaks instead of the sample's blank-line padding
    for i in (17, 26, 30):
        by_src[i].get_or_add_pPr().get_or_add_pageBreakBefore()

    # the sample cover fills an A4 page; course templates are US Letter (~1.8 cm
    # shorter), so the blank spacer lines on the cover get single line height
    for i in (6, 8, 10, 12, 14):
        sp = by_src[i].get_or_add_pPr().get_or_add_spacing()
        sp.set(qn('w:after'), '0')
        sp.set(qn('w:line'), '240')
        sp.set(qn('w:lineRule'), 'auto')

    # history table: the sample floats it under the approvals; keep it in-line
    hist = by_src[33]
    tpp = hist.find(qn('w:tblPr')).find(qn('w:tblpPr'))
    if tpp is not None:
        tpp.getparent().remove(tpp)
    gap = copy.deepcopy(kids[6])
    block.insert(block.index(hist), gap)

    return block, by_src, sample


def _fill(by_src, name, url_label):
    cover = by_src[2]
    runs = list(cover.iter(W_R))
    br_at = next(i for i, r in enumerate(runs) if r.find(qn('w:br')) is not None)
    after = [t for r in runs[br_at + 1:] for t in r.iter(W_T)]
    after[0].text = name
    for t in after[1:]:
        t.text = ''
    _set_text(by_src[3], f'Date: {FRONT_DATE}')

    rows = by_src[27].findall(qn('w:tr'))
    _set_cell(rows[0].findall(qn('w:tc'))[1], name)
    date_row = rows[7].findall(qn('w:tc'))
    _set_cell(date_row[1], FRONT_DATE)
    _set_cell(date_row[3], f'C1SE.61_Capstone_{name}')
    _set_cell(rows[8].findall(qn('w:tc'))[1], url_label)

    hrow = by_src[33].findall(qn('w:tr'))[2].findall(qn('w:tc'))
    short = name[:-len(' Document')] if name.endswith(' Document') else name
    for tc, v in zip(hrow, ('1.0', FRONT_DATE, f'Initial {short} baseline')):
        _set_cell(tc, v)


def _is_toc(el) -> bool:
    if _text(el).strip().upper().startswith('TABLE OF CONTENTS'):
        return True
    instr = ''.join(x.text or '' for x in el.iter(qn('w:instrText')))
    return 'TOC' in instr


def _new_footer(doc, src_ftr=None):
    """Create a footer part (copy of `src_ftr`, or empty) and return its rId."""
    fp = FooterPart.new(doc.part.package)
    el = fp.element
    for c in list(el):
        el.remove(c)
    if src_ftr is None:
        p = OxmlElement('w:p')
        ps = OxmlElement('w:pStyle')
        ps.set(qn('w:val'), 'Footer')
        p.get_or_add_pPr().append(ps)
        el.append(p)
    else:
        for c in src_ftr:
            el.append(copy.deepcopy(c))
    return doc.part.relate_to(fp, RT.FOOTER)


def _set_footers(doc, sect, sample):
    """Front pages: centered page number like the sample; cover: no footer.
    The sample has no page header, and re-using the body's header parts from a
    second section makes Word reject the file, so header references are dropped."""
    for ref in sect.findall(qn('w:footerReference')) + sect.findall(qn('w:headerReference')):
        sect.remove(ref)
    default_rid = _new_footer(doc, sample.sections[0].footer._element)
    first_rid = _new_footer(doc)
    anchor = sect.findall(qn('w:headerReference'))
    for typ, rid in (('default', default_rid), ('first', first_rid)):
        ref = OxmlElement('w:footerReference')
        ref.set(qn('w:type'), typ)
        ref.set(qn('r:id'), rid)
        if anchor:
            anchor[-1].addnext(ref)
            anchor = [ref]
        else:
            sect.insert(0, ref)
            anchor = [ref]


def _front_sectpr(doc, body, old_front, sample):
    """Section properties for the new front-matter section."""
    sample_sect = sample.element.body.find(qn('w:sectPr'))
    own = None
    for el in old_front:
        if el.tag == W_P and el.find(qn('w:pPr')) is not None:
            s = el.find(qn('w:pPr')).find(qn('w:sectPr'))
            if s is not None:
                own = s
    if own is not None:
        sect = copy.deepcopy(own)
    else:
        # single-section template: split the front matter into its own section and
        # move the cover-only settings (border, first-page footer, numbering) with it
        main = body.find(qn('w:sectPr'))
        sect = copy.deepcopy(main)
        for tag in ('w:pgBorders', 'w:titlePg', 'w:pgNumType'):
            e = main.find(qn(tag))
            if e is not None:
                main.remove(e)

    sec = Section(sect, None)
    smar = sample_sect.find(qn('w:pgMar'))
    mar = sect.find(qn('w:pgMar'))
    for a in ('top', 'right', 'bottom', 'left', 'header', 'footer', 'gutter'):
        mar.set(qn(f'w:{a}'), smar.get(qn(f'w:{a}')))
    old_b = sect.find(qn('w:pgBorders'))
    if old_b is not None:
        sect.remove(old_b)
    mar.addnext(copy.deepcopy(sample_sect.find(qn('w:pgBorders'))))
    sec.different_first_page_header_footer = True
    if sect.find(qn('w:pgNumType')) is None:
        pn = OxmlElement('w:pgNumType')
        pn.set(qn('w:start'), '0')
        cols = sect.find(qn('w:cols'))
        if cols is not None:
            cols.addprevious(pn)
        else:
            sect.find(qn('w:pgBorders')).addnext(pn)
    _set_footers(doc, sect, sample)
    return sect


def tidy_header_footer(doc, ctx):
    """Fix two layout slips inherited from the course templates.

    * Body footers end with 2-3 empty tab runs after the centred text. The
      extra tabs run past the right tab stop, so Word wraps the last word
      ("Document") onto a second line. Drop tab-only runs after the last text.
    * The UI template header carries a stray backtick; clear it.
    """
    fixed = 0
    for rel in doc.part.rels.values():
        if rel.is_external or rel.reltype not in (RT.FOOTER, RT.HEADER):
            continue
        el = rel.target_part.element
        for p in el.iter(W_P):
            txt = _text(p)
            if txt.strip() == '`':
                for t in p.iter(W_T):
                    t.text = ''
                fixed += 1
                continue
            if rel.reltype != RT.FOOTER or 'Mentor:' not in txt:
                continue
            runs = p.findall(W_R)
            last_text = max((i for i, r in enumerate(runs) if (_text(r)).strip()), default=-1)
            for r in runs[last_text + 1:]:
                kids = [c for c in r if c.tag != qn('w:rPr')]
                if kids and all(c.tag == qn('w:tab') for c in kids):
                    p.remove(r)
                    fixed += 1
    if fixed:
        ctx['header_footer_fixes'] = fixed


def apply(doc, ctx, file_name: str):
    name, url_label = doc_info(file_name)
    body = doc.element.body
    kids = list(body)
    toc_at = next((i for i, el in enumerate(kids) if _is_toc(el)), None)
    if toc_at is None:
        ctx.setdefault('warnings', []).append('front: table of contents not found')
        return
    old_front = kids[:toc_at]

    block, by_src, sample = _sample_block(doc)
    _fill(by_src, name, url_label)
    for el in block:
        _bake_sample_normal(el)
    sect = _front_sectpr(doc, body, old_front, sample)

    anchor = kids[toc_at]
    for el in old_front:
        body.remove(el)
    for el in block:
        anchor.addprevious(el)
    brk = OxmlElement('w:p')
    brk.get_or_add_pPr().append(sect)
    anchor.addprevious(brk)
    ctx['front'] = f'{name}: replaced {len(old_front)} elements with {len(block)}'
