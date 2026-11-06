"""Split a bundle file ('=== name' sections) into .mmd files and render PNGs.

Usage: python render.py bundle.txt [name ...]
"""
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
os.chdir(HERE)
bundle = sys.argv[1]
only = set(sys.argv[2:])
text = open(bundle, encoding='utf-8').read()
parts = re.split(r'^=== (\w+)\n', text, flags=re.M)[1:]
for name, body in zip(parts[::2], parts[1::2]):
    if only and name not in only:
        continue
    with open(name + '.mmd', 'w', encoding='utf-8') as f:
        f.write(body)
    r = subprocess.run(['mmdc.cmd', '-p', 'pcfg.json', '-i', name + '.mmd', '-o', name + '.png',
                        '-s', '3', '-b', 'white'], capture_output=True, text=True, timeout=180)
    print(name, r.returncode, r.stderr.strip()[-300:])
