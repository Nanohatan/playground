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
  version:doc.version,revision:0,turns:[],question:''});
 const s=sessions.get(doc.id);
 if(current!==s){
  $('prose').value=s.text;$('question').value=s.question;
 }
 current=s;
 $('prose').classList.toggle('serif',$('serif').checked);
 $('writingTitle').textContent=draftTitle(doc);
 writerState(s);drawChat(s);selectionCount();
}
$('prose').oninput=()=>{
 const s=current;s.revision++;s.text=$('prose').value;writerState(s);selectionCount();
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
 showQuote(s);
 for(const [question,reply,ref] of s.turns){
  show(box,'b','あなた');show(box,'p',ref?.mode==='revise'?ref.question:question);
  if(ref?.mode==='revise'){drawRevision(box,s,ref,reply);continue}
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
 const s=current,ref=s.quote,q=s.question.trim()||(ref?.mode==='revise'?'意味を保ちながら読みやすく推敲して。':'');
 if(!q||s.waiting)return;
 if(ref&&ref.revision!==s.revision){$('chatState').textContent='原稿が変わりました。選択し直してください。';return}
 s.waiting=q;s.chatError='';drawChat(s);
 try{
  const history=s.turns.slice(-6).map(pair=>pair.slice(0,2).map(x=>x.slice(0,8000)));
  const selection=ref?{start:ref.offset,end:ref.offset+Array.from(ref.text).length}:undefined;
  const data=await portalRequest('/draft/chat',{id:s.id,body:s.text,question:q,history,selection,mode:ref?.mode||'chat'});
  if(ref)ref.question=q;
  s.turns.push([ref?'「'+ref.text+'」\n'+q:q,data.reply,ref]);
  if(s.quote===ref)s.quote=null;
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

function selectionCount(){
 const field=$('prose');
 const text=field.value.slice(field.selectionStart,field.selectionEnd);
 $('selectionCount').textContent=text?Array.from(text).length+'文字を選択':'本文を選択して相談・推敲';
}
for(const event of ['onselect','onkeyup','onmouseup'])$('prose')[event]=selectionCount;
function attachSelection(mode){
 const field=$('prose'),start=field.selectionStart,end=field.selectionEnd;
 const text=field.value.slice(start,end);
 if(!text.trim()||Array.from(text).length>4000){
  $('selectionCount').textContent='本文を1〜4000文字選択してください';return;
 }
 current.quote={mode,start,end,text,offset:Array.from(field.value.slice(0,start)).length,revision:current.revision};
 if($('consult').hidden)$('toggleConsult').onclick();
 showQuote(current);$('question').focus();
}
$('quoteText').onclick=()=>attachSelection('chat');
$('reviseText').onclick=()=>attachSelection('revise');
$('dropQuote').onclick=()=>{current.quote=null;showQuote(current)};
function showQuote(s){
 const edit=s.quote?.mode==='revise';
 $('quotePanel').hidden=!s.quote;
 $('quoteMode').textContent=edit?'推敲する箇所':'引用した箇所';
 $('quoteBody').textContent=s.quote?.text||'';
 $('sendQuestion').textContent=edit?'修正案を生成':'送信';
 $('question').placeholder=edit?'例　説明を減らして会話を自然に（空欄でも生成可）':'この場面の緊張感を高めるには？';
}
// Character LCS for short selections. Bound memory for long passages.
function diffParts(before,after){
 const a=Array.from(before),b=Array.from(after),parts=[];
 let i=0,j=0,m=a.length,n=b.length;
 while(i<m&&a[i]===b[i]){i++;j++}
 while(m>i&&n>j&&a[m-1]===b[n-1]){m--;n--}
 parts.push(['same',a.slice(0,i).join('')]);
 if(m*n>500000||i===m||j===n){
  parts.push(['del',a.slice(i,m).join('')],['ins',b.slice(j,n).join('')]);
 }else{
  const rows=Array.from({length:m+1},()=>new Uint16Array(n+1));
  for(let x=m-1;x>=i;x--)for(let y=n-1;y>=j;y--)
   rows[x][y]=a[x]===b[y]?1+rows[x+1][y+1]:Math.max(rows[x+1][y],rows[x][y+1]);
  while(i<m||j<n){
   let kind,char;
   if(i<m&&j<n&&a[i]===b[j]){kind='same';char=a[i++];j++}
   else if(i<m&&(j===n||rows[i+1][j]>=rows[i][j+1])){kind='del';char=a[i++]}
   else{kind='ins';char=b[j++]}
   if(parts.at(-1)[0]===kind)parts.at(-1)[1]+=char;else parts.push([kind,char]);
  }
 }
 parts.push(['same',a.slice(m).join('')]);
 return parts;
}
function drawRevision(box,s,ref,reply){
 const card=show(box,'section','');card.className='revision';
 const parts=diffParts(ref.text,reply);
 for(const [heading,kind] of [['原文','del'],['修正案','ins']]){
  show(card,'b',heading);
  const p=show(card,'p','');
  for(const [tag,text] of parts)if(text&&(tag==='same'||tag===kind))show(p,tag==='same'?'span':tag,text);
 }
 const bar=show(card,'div','');bar.className='bar';
 if(ref.state){
  show(bar,'small',ref.state);
  if(ref.applied===s.revision)control(bar,'元に戻す',()=>applyRevision(s,ref,reply,'undo'));
 }else if(ref.revision!==s.revision)show(bar,'small','本文が変わったため適用できません。選択し直してください。');
 else if(ref.text===reply)show(bar,'small','変更はありません。');
 else{
  control(bar,'置き換え',()=>applyRevision(s,ref,reply,'replace'));
  control(bar,'直後に挿入',()=>applyRevision(s,ref,reply,'insert'));
  control(bar,'却下',()=>{ref.state='却下済み';drawChat(s)}).className='secondary';
 }
}
function applyRevision(s,ref,reply,action){
 if(s!==current)return;
 const undo=action==='undo',insert=action==='insert';
 if((undo?ref.applied:ref.revision)!==s.revision){drawChat(s);return}
 const start=ref.start,end=undo?ref.newEnd:ref.end;
 const text=undo?ref.text:insert?ref.text+'\n'+reply:reply;
 if(s.text.length-(end-start)+text.length>200000){$('chatState').textContent='本文が20万字を超えます。';return}
 const field=$('prose');
 field.setRangeText(text,start,end,'select');field.oninput();
 ref.state=undo?'取り消し済み':insert?'挿入済み':'置き換え済み';
 ref.newEnd=start+text.length;ref.applied=undo?null:s.revision;
 field.focus();drawChat(s);
}
