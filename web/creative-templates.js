import { appConfirm } from './dialog.js';
import { openSetupPlanner } from './setup-plan.js';
const $=id=>document.getElementById(id);
const el=(tag,text)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;return n;};
let draft=null,editingId=null,review=null,epoch=0,listEpoch=0;
async function api(body){const r=await fetch('/api/model-library/templates',body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});const data=await r.json();if(!r.ok)throw Error(data.error);return data;}
function note(message){$('templateStatus').textContent=message;}
function download(value,name){const blob=new Blob([JSON.stringify(value,null,2)+'\n'],{type:'application/json'}),url=URL.createObjectURL(blob),a=el('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function open(template,id=null){++epoch;draft=template;editingId=id;review=null;$('templateEditor').hidden=false;$('templateLoad').disabled=true;$('templateReview').replaceChildren();for(const [key,id]of [['name','templateName'],['description','templateDescription'],['creator','templateCreator'],['preferredLocation','templateLocation']])$(id).value=template[key]||'';$('templateSettings').value=JSON.stringify(template.settings,null,2);document.querySelector('.rail [data-view="models"]')?.click();$('templateName').focus();}
async function collect(){if(!draft)throw Error('Choose a template first.');let settings;try{settings=JSON.parse($('templateSettings').value);}catch{throw Error('Generation settings must be valid JSON.');}const data={...draft,name:$('templateName').value,description:$('templateDescription').value,creator:$('templateCreator').value,preferredLocation:$('templateLocation').value,settings};
  if(JSON.stringify(settings)!==JSON.stringify(draft.settings))return(await api({action:'capture',...data})).template;
  return data;
}
async function preview(){const serial=++epoch;review=null;$('templateLoad').disabled=true;const template=await collect(),result=await api({action:'preview',template,target:$('templateLocation').value});if(serial!==epoch)return;review=result;const root=$('templateReview');root.replaceChildren();const title=el('p',result.canApply?'Template checked':'Review required');title.className='chip '+(result.canApply?'ok':'warn');root.append(title);
  for (const p of result.plan.profiles) {
    const line = el('p', `${p.label} · ${p.experimental ? 'Experimental' : 'Supported workflow'} · ${p.localFilesPresent && result.plan.target === 'local' ? 'Files present, verify before use' : 'Installation needs checking'}`);
    line.className = 'hint';
    const fit = result.compatibility?.find(item => item.id === p.id);
    if (fit) {
      const chip = el('span', `${fit.location} · ${fit.label}`);
      chip.className = 'chip ' + (fit.tone === 'ok' ? 'ok' : fit.tone === 'bad' ? 'err' : 'warn');
      chip.title = fit.why;
      line.append(el('br'), chip);
    }
    const license = result.licenses.find(item => item.id === p.id);
    if (license) {
      const link = el('a', 'Model terms');
      link.href = license.url;
      link.target = '_blank';
      link.rel = 'noreferrer';
      link.className = 'edtool sm';
      link.title = p.label;
      link.setAttribute('aria-label', p.label + ' model terms');
      line.append(' ', link);
    }
    root.append(line);
  }
  const required = el('details'), files = el('ul');
  required.className = 'more';
  for (const file of result.plan.files) {
    const size = file.bytes < 1e7 ? (file.bytes / 1e6).toFixed(2) + ' MB' : (file.bytes / 1e9).toFixed(2) + ' GB';
    files.append(el('li', `${file.relative} · ${size}`));
  }
  required.append(el('summary', 'Required model files'), files);
  root.append(required);
  for(const issue of result.issues){const line=el('p',issue);line.className='hint warnhint';root.append(line);}
  for(const w of result.workflows)if(w.historicalHardwareValidated){const n=el('p','Historical A100 reference only; this computer still needs readiness checks.');n.className='hint';root.append(n);}
  for(const r of result.references){const line=el('p',`${r.provider}: ${r.id} · Unknown workflow compatibility`);line.className='hint';root.append(line);}
  const install=el('button','Review installation');install.type='button';install.className='edtool';install.disabled=!result.canApply;install.addEventListener('click',guarded(async()=>{
    const r=await fetch('/api/setup-plan',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({target:result.plan.target,selection:result.template.selection})});const p=await r.json();if(!r.ok)throw Error(p.error);
    await openSetupPlanner($('localModelPlan'),result.plan.target);
  }));root.append(install);
  const hint=el('p',`${(result.plan.storage.modelBytes/1e9).toFixed(2)} GB total model size`);hint.className='hint';root.append(hint);$('templateLoad').disabled=!result.canApply;note('Loading fills the form without installing models or starting a generation.');return result;
}
async function list(){const serial=++listEpoch,data=await api();if(serial!==listEpoch)return;const root=$('templateList');root.replaceChildren();for(const item of data.items){const row=el('div');row.className='cta';row.append(el('strong',item.template.name));for(const [label,fn]of [['Load',async()=>{open(item.template,item.id);await preview();}],['Edit',()=>open(item.template,item.id)],['Duplicate',()=>open({...item.template,name:(item.template.name+' copy').slice(0,80)})],['Export',()=>download(item.template,'template.aiplay-template.json')],['Delete',async()=>{if(await appConfirm(`Delete template “${item.template.name}”? Its model files and generated outputs are kept.`,{title:'Delete template',ok:'Delete template'})){await api({action:'delete',id:item.id,confirm:'DELETE TEMPLATE'});await list();}}]]){const b=el('button',label);b.type='button';b.className='edtool sm';b.addEventListener('click',()=>Promise.resolve().then(fn).catch(e=>note(e.message)));row.append(b);}root.append(row);}}
async function capture(selection,settings={},references=[],target){const location=target||$('catalogLocation').value;const data=await api({action:'capture',name:'New creative template',selection,settings,references,preferredLocation:location});open(data.template);await preview();}
function guarded(fn){return()=>Promise.resolve().then(fn).catch(e=>note(e.message));}
async function init(){if(!$('creativeTemplates'))return;
  $('templateNew').addEventListener('click',guarded(async()=>{const r=await fetch('/api/setup-plan?target='+$('catalogLocation').value),p=await r.json();if(!r.ok)throw Error(p.error);await capture(p.selection);}));
  $('templatePreview').addEventListener('click',guarded(preview));
  $('templateSave').addEventListener('click',guarded(async()=>{const template=await collect();const result=await api({action:'save',template,id:editingId});editingId=result.id;draft=result.template;await list();note('Template saved on this PC.');}));
  $('templateExport').addEventListener('click',guarded(async()=>{const result=await preview();if(result)download(result.template,'template.aiplay-template.json');}));
  $('templateBackup').addEventListener('click',guarded(async()=>{const data=await api();download({format:'aiplay-template-backup',version:1,templates:data.items.map(i=>i.template)},'templates-backup.json');}));
  $('templateClose').addEventListener('click',()=>{++epoch;$('templateEditor').hidden=true;draft=null;review=null;});
  $('templateLoad').addEventListener('click',guarded(async()=>{const result=await preview();if(!result?.canApply)return;const r=await fetch('/api/setup-plan',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({target:result.plan.target,selection:result.template.selection})});const p=await r.json();if(!r.ok)throw Error(p.error);if(p.activeMode!==result.plan.target){note('Plan saved. Choose '+(result.plan.target==='local'?'My Computer':'RunPod GPU')+' in the launcher to load its forms.');return;}for(const profile of result.plan.profiles)document.dispatchEvent(new CustomEvent('aiplay:setup-model',{detail:{target:result.plan.target,profile,settings:result.template.settings[profile.category]||{}}}));$('localModelPlan').dispatchEvent(new Event('aiplay:plan-refresh'));note('Plan loaded; forms check installed models. Review readiness before pressing Make.');}));
  for(const id of ['templateName','templateDescription','templateCreator','templateSettings','templateLocation'])$(id).addEventListener('input',()=>{
    if (!draft) return;
    ++epoch; review=null; $('templateLoad').disabled=true;
    // Discard the old fit and its installation button together when the target changes.
    $('templateReview').replaceChildren();
    note('Preview the changes before loading.');
  });
  $('templateImport').addEventListener('click',()=>$('templateFile').click());
  $('templateFile').addEventListener('change',guarded(async()=>{const file=$('templateFile').files[0];if(!file)return;++epoch;draft=null;review=null;$('templateLoad').disabled=true;$('templateEditor').hidden=true;if(file.size>16*1024*1024)throw Error('Template backup exceeds 16 MB.');const value=JSON.parse(await file.text());$('templateFile').value='';
    if(value.format==='aiplay-template-backup'){if(value.version!==1||Object.keys(value).some(k=>!['format','version','templates'].includes(k))||!Array.isArray(value.templates)||value.templates.length>200)throw Error('Invalid template backup.');const checked=[];for(const t of value.templates)checked.push(await api({action:'preview',template:t}));$('templateReview').replaceChildren();$('templateEditor').hidden=false;draft=null;review=null;$('templateLoad').disabled=true;for(const item of checked){const b=el('button',item.template.name);b.type='button';b.className='edtool';b.addEventListener('click',()=>{open(item.template);guarded(preview)();});$('templateReview').append(b);}note('Choose a backup template to preview and save.');}
    else {const result=await api({action:'preview',template:value});open(result.template);await preview();}
  }));
  document.addEventListener('aiplay:template-capture',e=>guarded(()=>capture(e.detail.selection,e.detail.settings,[],e.detail.target))());
  document.addEventListener('aiplay:template-reference',e=>guarded(async()=>{const {target,...reference}=e.detail;const r=await fetch('/api/setup-plan?target='+target),p=await r.json();if(!r.ok)throw Error(p.error);await capture(p.selection,{},[reference],target);})());
  await list();
}
if(typeof document!=='undefined')init().catch(e=>note(e.message));
