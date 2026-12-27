// Editing and chat state stays attached to the draft when navigating within the portal.
const sessions=new Map();
let current=null;
const pendingDraft=()=>[...sessions.values()].some(s=>s.saving||s.text!==s.saved);
function updateDraft(doc){
 model.drafts=[doc,...model.drafts.filter(d=>d.id!==doc.id)];
 model.drafts.sort((a,b)=>(b.date||'').localeCompare(a.date||''));
 indexData();
}
function writerState(s){
 if(s!==current)return;
 const chars=Array.from(s.text.replace(/^#+.*$/gm,'').replace(/\s/g,'')).length;
 $('wordCount').textContent=chars.toLocaleString()+' 文字';
 $('saveState').textContent=s.error||(s.saving?'保存中…':s.text!==s.saved?'未保存':'保存済み');
 $('saveText').disabled=$('saveCopy').disabled=!!s.saving;
}
async function saveText(s){
 clearTimeout(s.timer);
 if(s.saving||s.text===s.saved)return;
 s.saving=true;s.error='';writerState(s);
 try{
  const doc=await portalRequest('/draft/save',{id:s.id,body:s.text,version:s.version});
  s.saved=doc.body;s.version=doc.version;updateDraft(doc);
  if(current===s)$('writingTitle').textContent=draftTitle(doc);
 }catch(e){
  s.error='保存失敗　'+e.message;
  if(current!==s)$('status').textContent='第'+s.episode+'話の保存に失敗しました。原稿を開き直してください。';
 }finally{
  s.saving=false;writerState(s);
  if(!s.error&&s.text!==s.saved)s.timer=setTimeout(()=>saveText(s),500);
 }
}
function loadWriter(doc){
 if(current&&current.id!==doc?.id&&!current.error)saveText(current);
 $('writer').hidden=!doc;
 if(!doc){current=null;return}
 if(!sessions.has(doc.id))sessions.set(doc.id,{id:doc.id,episode:doc.episode,text:doc.body,saved:doc.body,
  version:doc.version,turns:[],question:''});
 const s=sessions.get(doc.id);
 if(current!==s){
  $('prose').value=s.text;$('question').value=s.question;
 }
 current=s;
 $('prose').classList.toggle('serif',$('serif').checked);
 $('writingTitle').textContent=draftTitle(doc);
 writerState(s);drawChat(s);
}
$('prose').oninput=()=>{
 const s=current;s.text=$('prose').value;writerState(s);
 clearTimeout(s.timer);
 if(!s.error)s.timer=setTimeout(()=>saveText(s),900);
};
$('prose').onkeydown=e=>{
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();saveText(current)}
};
$('saveText').onclick=()=>saveText(current);
async function createDraft(episode,title,body,source){
 const status=source?$('saveState'):$('draftError');
 const button=source?$('saveCopy'):$('createDraft');
 button.disabled=true;
 try{
  const doc=await portalRequest('/draft/create',{episode,title,body});
  updateDraft(doc);
  if(source&&source.text===body){
   clearTimeout(source.timer);source.text=source.saved;source.error='';
   sessions.delete(source.id);
  }
  if(!source)$('newDraft').close();
  location.hash=path('draft',doc.id);
 }catch(e){status.textContent=e.message}
 finally{button.disabled=false}
}
$('createDraft').onclick=()=>createDraft(Number($('draftNumber').value),$('draftName').value,'');
$('saveCopy').onclick=()=>createDraft(current.episode,'',current.text,current);
function bindWriter(doc){
 loadWriter(doc);
 if($('startDraft'))$('startDraft').onclick=()=>{
  $('draftNumber').value=1+Math.max(0,...model.drafts.map(d=>d.episode||0));
  $('draftName').value='';$('draftError').textContent='';$('newDraft').showModal();
 };
}
function drawChat(s){
 if(current!==s)return;
 const box=$('messages');box.replaceChildren();
 if(!s.turns.length&&!s.waiting)show(box,'p','展開や台詞について相談できます。回答は本文に反映されません。');
 for(const [question,reply] of s.turns){
  show(box,'b','あなた');show(box,'p',question);
  show(box,'b','Codex');show(box,'p',reply);
 }
 if(s.waiting){show(box,'b','あなた');show(box,'p',s.waiting)}
 $('chatState').textContent=s.waiting?'回答を待っています…':s.chatError||'Ctrl / ⌘ + Enter';
 $('sendQuestion').disabled=$('clearChat').disabled=!!s.waiting;
 box.scrollTop=box.scrollHeight;
}
$('question').oninput=()=>{current.question=$('question').value};
$('question').onkeydown=e=>{
 if(!e.isComposing&&e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();sendQuestion()}
};
async function sendQuestion(){
 const s=current,q=s.question.trim();
 if(!q||s.waiting)return;
 s.waiting=q;s.chatError='';drawChat(s);
 try{
  const history=s.turns.slice(-6).map(pair=>pair.map(x=>x.slice(0,8000)));
  const data=await portalRequest('/draft/chat',{id:s.id,body:s.text,question:q,history});
  s.turns.push([q,data.reply]);
  if(s.question.trim()===q){s.question='';if(current===s)$('question').value=''}
 }catch(e){s.chatError=e.message}
 finally{s.waiting='';drawChat(s)}
}
$('sendQuestion').onclick=sendQuestion;
$('clearChat').onclick=()=>{current.turns=[];drawChat(current)};
$('toggleConsult').onclick=()=>{
 const hidden=$('consult').hidden=!$('consult').hidden;
 $('splitter').hidden=hidden;
 $('toggleConsult').textContent=hidden?'相談を開く':'相談を閉じる';
};
function resizeDesk(value){
 const width=Math.max(35,Math.min(75,Math.round(value)));
 $('writingDesk').style.setProperty('--paper',width+'%');
 $('splitter').setAttribute('aria-valuenow',width);
}
$('splitter').onpointerdown=e=>e.target.setPointerCapture(e.pointerId);
$('splitter').onpointermove=e=>{
 if(!e.target.hasPointerCapture(e.pointerId))return;
 const rect=$('writingDesk').getBoundingClientRect();
 resizeDesk((e.clientX-rect.left)*100/rect.width);
};
$('splitter').onkeydown=e=>{
 if(['ArrowLeft','ArrowRight'].includes(e.key)){
  e.preventDefault();resizeDesk(Number(e.target.getAttribute('aria-valuenow'))+(e.key==='ArrowLeft'?-3:3));
 }
};
