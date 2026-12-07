from pathlib import Path
from datetime import datetime
root=Path('E:/Flow_veo')
for p in [Path.home()/'.chrome-cdp-profile',*root.glob('chrome-profile*')]:
 for q in p.glob('Default/IndexedDB/chrome-extension_doibgbebcgbecadimjcclbbhpaodijdp*'):
  print(str(p),q.name,datetime.fromtimestamp(max([q.stat().st_mtime]+[x.stat().st_mtime for x in q.glob('*')])).isoformat())
