from pathlib import Path
p=Path('src/agent/DirectorMasterTools.ts');s=p.read_text(encoding='utf-8').replace('import {runNodeSignatures}', 'import {runNodeSignatures,type RunReceipt}').replace('const receipt=n.data.runReceipt;', 'const receipt=n.data.runReceipt as RunReceipt|undefined;');p.write_text(s,encoding='utf-8')
