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
 if(!doc){vn.close();current=null;return}
 if(!sessions.has(doc.id))sessions.set(doc.id,{id:doc.id,episode:doc.episode,text:doc.body,saved:doc.body,
  version:doc.version,revision:0,refs:{body:true,history:true,names:[],previous:[]},turns:[],question:''});
 const s=sessions.get(doc.id);
 if(current!==s){
  $('prose').value=s.text;$('question').value=s.question;
 }
 current=s;
 vn.open(s);
 $('prose').classList.toggle('serif',$('serif').checked);
 $('writingTitle').textContent=draftTitle(doc);
 writerState(s);drawChat(s);selectionCount();referenceSummary();$('mentions').hidden=true;
}
$('prose').oninput=()=>{
 const s=current;s.revision++;s.text=$('prose').value;vn.edited();writerState(s);selectionCount();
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
  vn.created(doc,source);
  if(source&&source.text===body){
   clearTimeout(source.timer);source.text=source.saved;source.error='';
   sessions.delete(source.id);
  }
  if(!source)$('newDraft').close();
  location.hash=path('draft',doc.id);
 }catch(e){status.textContent=e.message}
 finally{button.disabled=false}
}
$('createDraft').onclick=()=>createDraft(Number($('draftNumber').value),$('draftName').value,vn.template());
$('saveCopy').onclick=()=>createDraft(current.episode,'',current.text,current);
function bindWriter(doc){
 loadWriter(doc);
 if($('openSerial'))$('openSerial').onclick=openSerial;
 if($('openEpub'))$('openEpub').onclick=openEpub;
 if($('openTrash'))$('openTrash').onclick=openTrash;
 for(const b of document.querySelectorAll('[data-remove-draft]'))b.onclick=()=>removeDraft(b.dataset.removeDraft);
 if($('startDraft'))$('startDraft').onclick=()=>{
  $('draftNumber').value=1+Math.max(0,...model.drafts.map(d=>d.episode||0));
  $('vnNew').value='novel';$('vnNew').onchange();$('draftName').value='';$('draftError').textContent='';$('newDraft').showModal();
 };
}
function drawChat(s){
 if(current!==s)return;
 const box=$('messages');box.replaceChildren();
 if(!s.turns.length&&!s.waiting)show(box,'p','展開や台詞について相談できます。回答は本文に反映されません。');
 showQuote(s);
 for(const [question,reply,ref,sources] of s.turns){
  show(box,'b','あなた');show(box,'p',ref?.mode==='revise'?ref.question:question);
  show(box,'small','参照 ・ '+sources);
  if(ref?.mode==='revise'){drawRevision(box,s,ref,reply);continue}
  show(box,'b','Codex');show(box,'p',reply);
 }
 if(s.waiting){show(box,'b','あなた');show(box,'p',s.waiting)}
 $('chatState').textContent=s.waiting?'回答を待っています…':s.chatError||'Ctrl / ⌘ + Enter';
 $('sendQuestion').disabled=$('clearChat').disabled=!!s.waiting;
 box.scrollTop=box.scrollHeight;
}
$('question').oninput=()=>{current.question=$('question').value;mentionChoices()};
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
  const sources=referenceLabels(s),references=s.refs;
  $('mentions').hidden=true;
  const data=await portalRequest('/draft/chat',{id:s.id,body:s.text,question:q,history:references.history?history:[],selection,mode:ref?.mode||'chat',references});
  if(ref)ref.question=q;
  s.turns.push([ref?'「'+ref.text+'」\n'+q:q,data.reply,ref,sources]);
  if(s.quote===ref)s.quote=null;
  if(s.question.trim()===q){s.question='';if(current===s)$('question').value=''}
 }catch(e){s.chatError=e.message}
 finally{s.waiting='';drawChat(s)}
}
$('sendQuestion').onclick=sendQuestion;
$('clearChat').onclick=()=>{current.turns=[];drawChat(current)};
$('toggleConsult').onclick=()=>{
 if(vn.toggleChat())return;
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
for(const event of ['onselect','onkeyup','onmouseup'])$('prose')[event]=()=>{selectionCount();vn.caret()};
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

const refLabels={body:'現在の本文',history:'直近6往復',plot:'この話のプロット',synopsis:'作品のあらすじ',style:'文体設定'};
function referenceLabels(s){
 const r=s.refs;
 return [...Object.keys(refLabels).filter(k=>r[k]).map(k=>refLabels[k]),...r.names,...r.previous].join('、')||'追加資料なし';
}
function referenceSummary(){
 $('refSummary').textContent=referenceLabels(current);
}
function refToggle(parent,text,on,change,disabled=false){
 const label=show(parent,'label',''),field=show(label,'input','');
 field.type='checkbox';field.checked=on;field.disabled=disabled;
 show(label,'span',text);
 field.onchange=()=>{change(field.checked);referenceSummary()};
}
function chooseRef(key,value,checked){
 const items=new Set(current.refs[key]);
 if(checked)items.add(value);else items.delete(value);
 current.refs[key]=[...items];referenceSummary();
}
function refMatches(query){
 const term=query.trim().toLowerCase();
 const matches=[...people,...world].filter(name=>facts(name).some(r=>!legacy(r))&&
  (name.toLowerCase().includes(term)||facts(name).some(r=>!legacy(r)&&/呼び名|異名|通称|別名/.test(r.predicate)&&r.value.toLowerCase().includes(term))));
 return matches.sort((a,b)=>Number(current.text.includes(b))-Number(current.text.includes(a)));
}
function showProfile(name){
 const card=$('refCard');card.replaceChildren();
 if(!name){show(card,'small','該当する項目はありません。');return}
 const r=current.refs,ep=current.episode;
 show(card,'h3',name);
 refToggle(card,'相談に含める',r.names.includes(name),on=>{
  chooseRef('names',name,on);renderNames(name);
 });
 const rows=facts(name).filter(f=>!legacy(f));
 const edges=model.relationships.filter(x=>(x.subject===name||x.target===name)&&
  (!x.valid_from||x.valid_from<=ep)&&(!x.valid_to||x.valid_to>=ep));
 const dl=show(card,'dl','');
 const field=(k,v)=>{show(dl,'dt',k);show(dl,'dd',v)};
 if(person(name)){
  for(const keys of [['一人称'],['二人称'],['口調','話し方'],['性格','基本性格'],['概要'],['台詞例','台詞']]){
   const item=rows.find(f=>keys.includes(f.predicate));
   if(item||keys[0]==='一人称')field(keys[0],item?.value||'未登録');
  }
  const affiliation=edges.filter(x=>x.subject===name&&x.category==='所属').map(x=>x.target);
  const fixed=rows.find(x=>['所属','所属勢力','所属組織'].includes(x.predicate)&&!x.target);
  if(affiliation.length||fixed)field('所属',affiliation.join('、')||fixed.value);
 }else for(const row of rows)field(label(row.predicate),row.value);
 show(card,'b','第'+ep+'話の関係');
 if(!edges.length)show(card,'p','未登録');
 for(const x of edges)show(card,'p',x.subject+' → '+x.target+'（'+x.predicate+'）');
}
function renderNames(preferred){
 const list=$('refNames'),names=refMatches($('findRef').value);
 list.replaceChildren();
 for(const name of names){
  const b=control(list,(current.refs.names.includes(name)?'✓ ':'')+name,()=>showProfile(name));
  b.className='ghost';
 }
 showProfile(names.includes(preferred)?preferred:names[0]);
}
function openReferences(query){
 const r=current.refs,basics=$('refBasics'),past=$('pastChoices');
 basics.replaceChildren();past.replaceChildren();
 const missing={plot:!model.plans[current.episode],synopsis:!model.synopsis,style:!model.notes};
 for(const [k,text] of Object.entries(refLabels)){
  refToggle(basics,text+(missing[k]?'（未登録）':''),!!r[k],on=>r[k]=on,missing[k]&&!r[k]);
 }
 for(const d of model.drafts.filter(d=>d.episode&&d.episode<current.episode)){
  refToggle(past,draftTitle(d)+' ・ '+d.id,r.previous.includes(d.id),on=>chooseRef('previous',d.id,on));
 }
 $('pastPanel').hidden=!past.children.length;
 $('findRef').value=query;renderNames(query);
 $('refDialog').showModal();
}
$('findRef').oninput=()=>renderNames();
$('pickRefs').onclick=()=>openReferences('');
$('profileText').onclick=()=>{
 const f=$('prose');
 openReferences(f.value.slice(f.selectionStart,f.selectionEnd).trim().slice(0,100));
};
$('doneRefs').onclick=()=>$('refDialog').close();
function mentionChoices(){
 const list=$('mentions'),field=$('question'),end=field.selectionStart;
 const match=field.value.slice(0,end).match(/[@＠]([^@＠\s]*)$/u);
 list.replaceChildren();list.hidden=true;
 if(!match)return;
 for(const name of refMatches(match[1]).slice(0,6)){
  list.hidden=false;
  control(list,name,()=>{
   field.setRangeText('@'+name+' ',end-match[0].length,end,'end');
   current.question=field.value;chooseRef('names',name,true);
   list.hidden=true;field.focus();
  }).className='ghost';
 }
}

$('deleteDraft').onclick=()=>removeDraft(current.id);
async function removeDraft(id){
 const doc=model.drafts.find(d=>d.id===id),s=sessions.get(id);
 if(!doc?.episode)return;
 if(s&&(s.saving||s.saved!==s.text||s.waiting)){
  alert('保存や相談が完了してから削除してください。');return;
 }
 if(!confirm(draftTitle(doc)+'\n'+id+'\nこの原稿だけをごみ箱に移しますか？ 原稿一覧のごみ箱から復元できます。'))return;
 $('prose').readOnly=true;
 try{
  await portalRequest('/draft/delete',{id,version:doc.version});
  sessions.delete(id);
  for(const session of sessions.values())session.refs.previous=session.refs.previous.filter(x=>x!==id);
  model.drafts=model.drafts.filter(d=>d.id!==id);indexData();
  put('recent',get('recent',[]).filter(r=>r.url!==path('draft',id)));
  if(current?.id===id)location.hash=path('draft');
  else render();
 }catch(e){alert(e.message)}
 finally{$('prose').readOnly=false}
}
async function openTrash(){
 const dialog=$('draftTrash'),list=$('trashItems'),status=$('trashStatus');
 list.replaceChildren();status.textContent='読み込み中…';dialog.showModal();
 try{
  const {items}=await portalRequest('/draft/trash');
  status.textContent=items.length?'':'ごみ箱は空です。';
  for(const item of items){
   const row=show(list,'div','');row.className='draftRow';
   const text=show(row,'div','');
   show(text,'strong',item.title||'第'+item.episode+'話');
   show(text,'small',item.id);
   const button=control(row,'復元',async()=>{
    button.disabled=true;
    try{
     const doc=await portalRequest('/draft/restore',{id:item.id,version:item.version});
     updateDraft(doc);dialog.close();render();
     $('status').textContent='原稿を復元しました。';
    }catch(e){status.textContent=e.message;button.disabled=false}
   });
  }
 }catch(e){status.textContent=e.message}
}

let bookParts=[];
function bookCount(){
 const n=bookParts.filter(p=>p.include).length;
 $('epubCount').textContent=n+' / '+bookParts.length+'件を収録';
 $('epubDownload').disabled=!n;
}
function drawBook(){
 const list=$('epubItems');
 list.replaceChildren();
 bookParts.forEach((part,i)=>{
  const row=show(list,'div','');
  const label=show(row,'label',''),check=show(label,'input','');
  check.type='checkbox';check.checked=part.include;
  check.onchange=()=>{part.include=check.checked;bookCount()};
  const text=show(label,'span',part.title);
  const date=part.date?new Date(part.date).toLocaleString('ja-JP'):'日時不明';
  show(text,'small',date+(part.estimated?'（推定）':'')+' ・ '+part.id);
  for(const [offset,arrow] of [[-1,'↑'],[1,'↓']]){
   const dest=i+offset;
   const b=control(row,arrow,()=>{
    bookParts.splice(i,1);bookParts.splice(dest,0,part);
    drawBook();list.children[dest].scrollIntoView({block:'nearest'});
   });
   b.className='secondary';b.disabled=!bookParts[dest];
   b.setAttribute('aria-label',part.title+(offset<0?'を上へ':'を下へ'));
  }
 });
 bookCount();
}
async function openEpub(){
 const dialog=$('epubDialog'),status=$('epubStatus');
 bookParts=[];drawBook();
 $('epubTitle').value=model.title;$('epubAuthor').value='';
 dialog.showModal();
 if(pendingDraft()){status.textContent='未保存の原稿があります。保存後に開き直してください。';return}
 status.textContent='原稿を確認中…';
 try{
  const data=await portalRequest('/epub/contents');
  bookParts=data.items.map((part,index)=>({...part,index,include:true}));
  drawBook();
  status.textContent=bookParts.length?'':'本文のある原稿がありません。';
 }catch(e){status.textContent=e.message}
}
$('epubClose').onclick=()=>$('epubDialog').close();
$('epubAll').onclick=()=>{bookParts.forEach(p=>p.include=true);drawBook()};
$('epubNone').onclick=()=>{bookParts.forEach(p=>p.include=false);drawBook()};
$('epubReset').onclick=()=>{bookParts.sort((a,b)=>a.index-b.index);drawBook()};
$('epubDownload').onclick=async()=>{
 const title=$('epubTitle').value.trim(),author=$('epubAuthor').value.trim();
 const status=$('epubStatus'),button=$('epubDownload');
 if(!title){status.textContent='書名を入力してください。';return}
 const items=bookParts.filter(p=>p.include).map(({id,version})=>({id,version}));
 button.disabled=true;status.textContent='EPUBを作成中…';
 try{
  const blob=await sendRequest('/epub/export',{title,author,items});
  const link=document.createElement('a');
  link.href=URL.createObjectURL(blob);
  link.download=Array.from(title.replace(/[\\/:*?"<>|]/g,'_')).slice(0,60).join('')+'.epub';
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),60000);
  status.textContent=items.length+'件をまとめてダウンロードを開始しました。';
 }catch(e){status.textContent=e.message}
 finally{bookCount()}
};

async function openSerial(){
 const dialog=$('serialDialog'),status=$('serialStatus'),start=$('serialStart'),
       pause=$('serialPause'),close=$('serialClose'),book=$('serialBook'),fields=$('serialFields');
 let state,stop=false,changed=false;
 start.disabled=fields.disabled=book.hidden=true;
 close.onclick=()=>dialog.close();
 dialog.oncancel=e=>{if(close.disabled)e.preventDefault()};
 dialog.onclose=()=>{if(changed)location.reload()};
 book.onclick=()=>{dialog.onclose=null;dialog.close();$('epubDialog').addEventListener('close',()=>location.reload(),{once:true});openEpub()};
 dialog.showModal();
 status.textContent='作品を確認中…';
 function display(){
  fields.disabled=!!state.total;
  const complete=state.total>0&&state.done===state.total;
  book.hidden=!complete;
  start.disabled=complete;
  start.textContent=state.total?'続きから生成':'生成開始';
  if(state.total){
   $('serialTheme').value=state.theme;
   $('serialSize').value=state.size;
   $('serialCount').value=state.total;
  }
  status.textContent=(state.total?state.done+' / '+state.total+'話 保存済み':'構成1回と各話ごとにAIを実行します。')+'　執筆モデル '+selectedWriter();
 }
 try{state=await portalRequest('/serial/status');display()}
 catch(e){status.textContent=e.message;return}
 pause.onclick=()=>{stop=true;pause.disabled=true;status.textContent='現在の処理が終わったら停止します。'};
 start.onclick=async()=>{
  stop=false;
  close.disabled=start.disabled=fields.disabled=true;
  pause.disabled=false;
  try{
   do{
    status.textContent=state.total?'第'+(state.done+1)+'話 / 全'+state.total+'話を執筆中…':'人物と全体構成を作成中…';
    state=await portalRequest('/serial/step',{done:state.done,planned:!!state.total,theme:$('serialTheme').value,
      count:$('serialCount').valueAsNumber,size:$('serialSize').valueAsNumber});
    changed=true;
   }while(!stop&&state.done<state.total);
   display();
  }catch(e){display();status.textContent=e.message}
  finally{close.disabled=false;pause.disabled=true}
 };
}
