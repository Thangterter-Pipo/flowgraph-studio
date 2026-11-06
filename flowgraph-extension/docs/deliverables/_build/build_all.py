"""Build the FlowGraph document set (VI + EN) from the original-style templates.

Usage:  python build_all.py [doc_key ...]
Output: ../vi/*.docx and ../en/*.docx  (TOC refreshed + PDF check via Word COM
        when --word is given).
"""
from __future__ import annotations

import importlib
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import docfill as F  # noqa: E402

TEMPLATE_DIR = os.environ.get(
    'FG_TEMPLATE_DIR',
    os.path.join(HERE, 'template'))
OUT = os.path.abspath(os.path.join(HERE, '..'))

DOCS = [
    ('d01_proposal', '01_Project_Proposal'),
    ('d02_plan', '02_Project_Plan'),
    ('d03_brd', '03_BRD'),
    ('d04_srs', '04_SRS'),
    ('d051_api_plan', '05.1_API_Integration_Plan'),
    ('d052_api_design', '05.2_API_Design_Integration'),
    ('d06_data', '06_Database_Design_Data_Mapping'),
    ('d07_ui', '07_UI_Design'),
    ('d08_security', '08_Security_Authorization'),
    ('d09_test_plan', '09_Test_Plan'),
    ('d10_test_case', '10_Test_Case'),
]


def word_finalize(paths: list[str], pdf_dir: str | None):
    """Update all fields/TOC in Word and optionally export PDFs for review."""
    ps = []
    ps.append("$ErrorActionPreference='Continue'")
    ps.append('$w=New-Object -ComObject Word.Application; $w.Visible=$false; $w.DisplayAlerts=0')
    ps.append('try {')
    for p in paths:
        wp = p.replace("'", "''")
        base_name = os.path.basename(p)
        ps.append(f"  try {{")
        ps.append(f"    Write-Host 'Updating TOC: {base_name}...'")
        ps.append(f"    $d=$w.Documents.Open('{wp}',$false,$false)")
        ps.append('    foreach($t in $d.TablesOfContents){$t.Update()}')
        ps.append('    $d.Fields.Update() | Out-Null')
        ps.append('    foreach($t in $d.TablesOfContents){$t.Update()}')
        ps.append('    $d.Save()')
        if pdf_dir:
            pdf = os.path.join(pdf_dir, os.path.splitext(os.path.basename(p))[0] + '.pdf').replace("'", "''")
            ps.append(f"    $d.ExportAsFixedFormat('{pdf}',17)")
        ps.append('    $d.Close(0)')
        ps.append(f"    Write-Host '  [OK] {base_name}'")
        ps.append(f"  }} catch {{")
        ps.append(f"    Write-Host '  [WARN] Failed to update {base_name}: ' $_.Exception.Message")
        ps.append(f"    if ($d) {{ try {{ $d.Close(0) }} catch {{}} }}")
        ps.append(f"  }}")
    ps.append('} finally {')
    ps.append('  $w.Quit()')
    ps.append('  [System.Runtime.InteropServices.Marshal]::ReleaseComObject($w) | Out-Null')
    ps.append('}')
    script = os.path.join(os.environ.get('TEMP', HERE), 'fg_word_finalize.ps1')
    with open(script, 'w', encoding='utf-8-sig') as f:
        f.write('\n'.join(ps))
    subprocess.run(['powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script], check=True)


def main(argv):
    want = [a for a in argv if not a.startswith('--')]
    use_word = '--word' in argv
    pdf_dir = os.path.join(os.environ.get('TEMP', HERE), 'fg_pdf') if '--pdf' in argv else None
    if pdf_dir:
        os.makedirs(pdf_dir, exist_ok=True)
    built = []
    for mod_name, base in DOCS:
        if want and mod_name not in want and base not in want:
            continue
        mod = importlib.import_module('specs.' + mod_name)
        for lang in ('vi', 'en'):
            spec = mod.spec(lang)
            suffix = 'VI' if lang == 'vi' else 'EN'
            out = os.path.join(OUT, lang, f'{base}_FlowGraph_{suffix}.docx')
            ctx = F.build(spec, TEMPLATE_DIR, out)
            left = F.leftover_placeholders(out)
            print(f'[{lang}] {os.path.basename(out)}  warnings={len(ctx.get("warnings", []))} leftover={len(left)}')
            for w in ctx.get('warnings', []):
                print('    WARN', w)
            if left:
                print('    LEFT', sorted(set(left))[:6], len(left))
            built.append(out)
    if use_word and built:
        word_finalize(built, pdf_dir)
        print('Word finalize done', 'pdf ->' + pdf_dir if pdf_dir else '')


if __name__ == '__main__':
    main(sys.argv[1:])
