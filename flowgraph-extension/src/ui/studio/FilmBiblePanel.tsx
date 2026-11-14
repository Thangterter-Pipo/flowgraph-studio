import React, { useEffect, useState } from 'react';
import { BookOpen, X } from 'lucide-react';
import { readFilmBible, updateFilmBible, type FilmBibleSection, type FilmBible } from '../../agent/filmBible';

const sections: Array<{value:FilmBibleSection;label:string}>=[
  {value:'project',label:'Dự án'}, {value:'style',label:'Phong cách'},
  {value:'characters',label:'Nhân vật'}, {value:'locations',label:'Bối cảnh'},
  {value:'shots',label:'Cảnh quay'}, {value:'decisions',label:'Quyết định'},
];
const fields: Record<'project' | 'style',Array<{key:string;label:string}>>={
  project:[
    {key:'title',label:'Tên phim'}, {key:'logline',label:'Ý tưởng một câu'},
    {key:'genre',label:'Thể loại'}, {key:'targetDuration',label:'Thời lượng'},
    {key:'aspectRatio',label:'Tỷ lệ khung hình'},
  ],
  style:[
    {key:'visual',label:'Phong cách hình ảnh'}, {key:'camera',label:'Camera'},
    {key:'lighting',label:'Ánh sáng'}, {key:'pacing',label:'Nhịp phim'},
    {key:'audio',label:'Âm thanh'},
  ],
};
const listSections: FilmBibleSection[]=['characters','locations','shots','decisions'];
type Props={projectId:string;onClose:()=>void};
export function FilmBiblePanel({projectId,onClose}:Props) {
  const [bible,setBible]=useState<FilmBible>(()=>readFilmBible(projectId));
  const [section,setSection]=useState<FilmBibleSection>('project');
  const [entryId,setEntryId]=useState('');
  const [draft,setDraft]=useState<Record<string,string>>({});
  const [message,setMessage]=useState('');
  const list=listSections.includes(section) ? bible[section as 'characters'|'locations'|'shots'|'decisions'] : [];
  useEffect(()=>{
    setBible(readFilmBible(projectId));
    setSection('project');setEntryId('');setMessage('');
  },[projectId]);
  useEffect(()=>{
    if(section==='project'||section==='style') {
      setDraft({...bible[section]});
    } else {
      const item=list.find(x=>x.id===entryId);
      setDraft(item?{name:item.name,description:item.description,referenceMediaId:item.referenceMediaId??''}:
        {name:'',description:'',referenceMediaId:''});
    }
  },[bible,section,entryId]);
  const save=()=>{
    try {
      const fieldsToSave = (section==='project'||section==='style')
        ? Object.fromEntries(fields[section].map(f=>[f.key,draft[f.key]||'']))
        : {name:draft.name||'',description:draft.description||'',
            ...(draft.referenceMediaId?{referenceMediaId:draft.referenceMediaId}:{})};
      const updated=updateFilmBible(projectId,{
        section,expectedRevision:bible.revision,
        ...(listSections.includes(section)?{id:entryId.trim()}:{}),
        fields:fieldsToSave,
      });
      setBible(updated);
      setMessage('Đã lưu · revision '+updated.revision);
    } catch(error){
      const code=error instanceof Error?error.message:'SAVE_FAILED';
      if(code==='STALE_FILM_BIBLE_REVISION') {
        setBible(readFilmBible(projectId));
        setMessage('Film Bible đã thay đổi ở nơi khác. Dữ liệu mới được nạp lại; kiểm tra trước khi lưu tiếp.');
      } else setMessage('Không thể lưu: '+code);
    }
  };
  return <section className="director-bible-panel" role="dialog" aria-modal="false" aria-label="Film Bible dự án"
      onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();onClose();}}}>
    <div className="director-bible-heading">
      <span><BookOpen size={16}/> Film Bible</span>
      <button type="button" title="Đóng Film Bible" aria-label="Đóng Film Bible" onClick={onClose}><X size={16}/></button>
    </div>
    <div className="director-bible-meta">Chỉ dự án hiện tại · Bản {bible.revision} · Lưu trên thiết bị</div>
    <label className="director-bible-label">Thành phần
      <select aria-label="Chọn phần Film Bible" value={section}
        onChange={e=>{setSection(e.target.value as FilmBibleSection);setEntryId('');setMessage('');}}>
        {sections.map(s=><option key={s.value} value={s.value}>{s.label}</option>)}
      </select>
    </label>
    {section==='project'||section==='style' ? fields[section].map(f=>
      <label key={f.key} className="director-bible-label">{f.label}
        <textarea rows={f.key==='logline'||f.key==='visual'?2:1} maxLength={1600}
          value={draft[f.key]??''}
          onChange={e=>setDraft(d=>({...d,[f.key]:e.target.value}))}/>
      </label>) : <>
      <label className="director-bible-label">Mục đã lưu
        <select value={entryId} aria-label="Chọn mục Film Bible"
          onChange={e=>{setEntryId(e.target.value);setMessage('');}}>
          <option value="">Tạo mới</option>
          {list.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      <label className="director-bible-label">Mã duy nhất
        <input aria-label="Mã mục Film Bible" placeholder="vd: main_character" maxLength={64}
          disabled={Boolean(list.find(x=>x.id===entryId))} value={entryId}
          onChange={e=>setEntryId(e.target.value)}/>
      </label>
      <label className="director-bible-label">Tên
        <input aria-label="Tên mục Film Bible" maxLength={120} value={draft.name??''}
          onChange={e=>setDraft(d=>({...d,name:e.target.value}))}/>
      </label>
      <label className="director-bible-label">Mô tả nhất quán
        <textarea rows={3} aria-label="Mô tả mục Film Bible" maxLength={1600}
          value={draft.description??''}
          onChange={e=>setDraft(d=>({...d,description:e.target.value}))}/>
      </label>
      <label className="director-bible-label">Media ID tham chiếu (tùy chọn)
        <input aria-label="Media ID tham chiếu" maxLength={150} value={draft.referenceMediaId??''}
          onChange={e=>setDraft(d=>({...d,referenceMediaId:e.target.value}))}/>
      </label>
    </>}
    {message && <div role="status" className="director-bible-status">{message}</div>}
    <div className="director-bible-actions">
      <button type="button" onClick={()=>{setBible(readFilmBible(projectId));setMessage('Đã tải lại dữ liệu.');}}>Tải lại</button>
      <button type="button" className="primary" onClick={save}>Lưu thay đổi</button>
    </div>
  </section>;
}
