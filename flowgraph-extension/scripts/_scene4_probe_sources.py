from pathlib import Path
import subprocess,json,hashlib
root=Path.home()/'Downloads'
items=[
 ('scene1','4808013c-35f8-4fc0-8257-92c712e62050','Characters_testing_food_indoors_7df31f8d (1).mp4',3),
 ('scene2','afcc36ff-972e-4eed-87ca-9e23af56e58e','Bimo_and_Naya_dining_indoors_8b94ba82.mp4',4),
 ('scene3','ced3d6cf-f415-44ef-8837-af655d9bf251','Bimo_and_Naya_dining_indoors_4fa947c4.mp4',4),
 ('scene4','39e35c6e-d243-4ed0-9922-d9e21356664f','Bimo_and_Naya_in_dining_55e96ad8.mp4',4)]
manifest=[]
for name,mediaId,file,seconds in items:
 path=root/file
 if not path.exists():raise FileNotFoundError(path)
 probe=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration,size:stream=index,codec_name,codec_type,width,height,avg_frame_rate','-of','json',str(path)],text=True))
 with path.open('rb') as f:sha=hashlib.file_digest(f,'sha256').hexdigest()
 manifest.append(dict(scene=name,mediaId=mediaId,path=str(path),target=seconds,probe=probe,sha256=sha))
 print(name,mediaId,'duration',probe['format']['duration'],'size',path.stat().st_size,'streams',[(x.get('codec_type'),x.get('codec_name'),x.get('width'),x.get('height'),x.get('avg_frame_rate')) for x in probe.get('streams',[])])
out=Path('evidence/scene4_original_sources_manifest.json');out.write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf-8')
print('MANIFEST',out)
