let worldDirty=false;
function worldEditor(name){
 const container=$('worldFields'),rows=facts(name);
 container.replaceChildren();worldDirty=false;
 $('worldName').value=name;$('worldName').readOnly=!!rows.length;
 $('worldKind').value=rows[0]?.kind||'世界';$('worldKind').disabled=!!rows.length;
 $('edit').oninput=()=>worldDirty=true;
 const fields=[],snapshot=model.editToken;
 function addField(row){
  const block=show(container,'article','');
  const key=show(show(block,'label','項目名'),'input','');
  key.value=row?.predicate||'';key.readOnly=!!row;key.maxLength=150;
  const field=show(show(block,'label','内容'),'textarea','');
  field.value=row?.value||'';field.maxLength=3000;
  const target=show(show(block,'label','参照先の名前（任意）'),'input','');
  target.value=row?.target||'';
  fields.push({key,field,target,row});
 }
 rows.forEach(addField);
 if(!rows.length)addField();
 $('addWorldField').onclick=()=>addField();
 $('saveWorld').onclick=()=>{
  const subject=$('worldName').value.trim(),kind=$('worldKind').value;
  const changes=fields.filter(({field,row,target,key})=>row?
   field.value!==row.value||target.value!==(row.target||''):key.value||field.value||target.value)
   .map(({key,field,target})=>({subject,kind,predicate:key.value,value:field.value,target:target.value.trim()||null}));
  if(!changes.length){$('status').textContent='変更する項目を入力してください。';return}
  run('/apply',{snapshot,changes},()=>{worldDirty=false;editName=subject;refreshData()});
 };
}
const labels={title:'見出し',trigger:'きっかけ',action:'行動',change:'変化'};
let episode=0,revision=0,events=[],dirty=false;
function changed(){
 dirty=true;$('state').textContent='未保存';$('options').replaceChildren();$('status').textContent='';
}
function control(parent,label,fn){
 const b=show(parent,'button',label);b.onclick=fn;return b;
}
function drawPlan(){
 const box=$('timeline');box.replaceChildren();
 if(!events.length)show(box,'p','まだ展開はありません。下のボタンで提案を受けるか、自分で追加できます。');
 events.forEach((e,i)=>{
  const card=show(box,'article','');
  const top=show(card,'header','');
  const summary=show(top,'b',(i+1)+'　'+(e.title||'新しい展開'));
  if(i)control(top,'↑',()=>move(i,-1));
  if(i<events.length-1)control(top,'↓',()=>move(i,1));
  control(top,'削除',()=>{events.splice(i,1);changed();drawPlan()});
  const details=show(card,'details','');
  show(details,'summary',e.change||'内容を編集');
  details.open=!e.title;
  for(const [key,label] of Object.entries(labels)){
   const item=show(details,'label',label);
   const field=show(item,'textarea','');field.value=e[key];field.rows=key==='title'?1:2;field.maxLength=500;
   field.oninput=()=>{e[key]=field.value;changed();
    summary.textContent=(i+1)+'　'+e.title;
    details.querySelector('summary').textContent=e.change||'内容を編集';
   };
  }
 });
}
function move(i,d){events.splice(i+d,0,events.splice(i,1)[0]);changed();drawPlan()}
function add(items){
 if(events.length+items.length>50){$('status').textContent='1話は50件までです。';return}
 events.push(...items);changed();drawPlan();$('timeline').lastChild.scrollIntoView({block:'nearest'});
}
let plotPeople=new Set();
function drawPlotPeople(){
 const box=$('plotPeople'),query=$('plotSearch').value.trim().toLowerCase();
 const candidates=model.entities.filter(p=>p.kind==='人物'||person(p.name));
 box.replaceChildren();
 function summary(){
  const names=candidates.filter(p=>plotPeople.has(p.id)).map(p=>p.name);
  $('plotSelected').textContent=names.length?'選択中（'+names.length+'人）　'+names.join('、'):'指定なし';
 }
 summary();
 for(const p of candidates){
  if(!p.name.toLowerCase().includes(query)&&!plotPeople.has(p.id))continue;
  const label=show(box,'label',''),check=show(label,'input','');
  check.type='checkbox';check.checked=plotPeople.has(p.id);
  show(label,'span',p.name);
  check.onchange=()=>{
   if(check.checked)plotPeople.add(p.id);else plotPeople.delete(p.id);
   summary();changed();
  };
 }
 if(!box.children.length)show(box,'p',candidates.length?'該当する人物はいません。':'登場人物が未登録です。');
}
$('plotSearch').oninput=drawPlotPeople;
function loadPlan(){
 if(dirty&&!confirm('未保存の編集を破棄して読み込みますか？'))return;
 const n=Number($('episode').value);
 run('/outline/load',{episode:n},data=>{
  $('trialLines').value=$('trialStyle').value=$('trialStatus').textContent='';
  $('trialResults').replaceChildren();$('trialChoices').replaceChildren();$('trialSaved').replaceChildren();
  plotPeople=new Set(data.people||[]);$('plotSearch').value='';drawPlotPeople();
  episode=n;put('episode',n);events=data.events;revision=data.revision;dirty=false;
  $('heading').textContent='第'+episode+'話';$('goal').value=data.goal;
  $('state').textContent=revision?'保存済み':'新規';
  $('command').textContent='保存後の執筆コマンド　python rewrite.py --episode '+episode+' --outline';
  $('planner').hidden=false;drawEpisodeContext();$('options').replaceChildren();drawPlan();
 });
}
function plan(){return {episode,revision,goal:$('goal').value,people:[...plotPeople],events}}
$('loadPlan').onclick=loadPlan;$('goal').oninput=changed;
$('manual').onclick=()=>add([{title:'',trigger:'',action:'',change:''}]);
$('savePlan').onclick=()=>run('/outline/save',plan(),data=>{
 model.plans[episode]=JSON.parse(JSON.stringify(plan()));indexData();revision=data.revision;dirty=false;drawEpisodeContext();$('state').textContent='保存済み';
 $('status').textContent='第'+episode+'話の構成を保存しました。';
});
function suggest(mode){
 run('/outline/suggest',{...plan(),mode},data=>{
  const box=$('options');box.replaceChildren();
  show(box,'h2',mode==='next'?'ひとつ選んで追加':'連続する4つの展開');
  data.events.forEach((e,i)=>{
   const card=show(box,'article','');
   show(card,'b',(i+1)+'　'+e.title);
   for(const k of ['trigger','action','change'])show(card,'p',labels[k]+'　'+e[k]);
   if(mode==='next')control(card,'この案を採用',()=>add([e]));
  });
  if(mode==='sequence')control(box,'4つの展開を追加して編集',()=>add(data.events));
  box.scrollIntoView({block:'start'});
 });
}
$('alternatives').onclick=()=>suggest('next');$('sequence').onclick=()=>suggest('sequence');
window.onbeforeunload=e=>{if(pendingDraft()||dirty||styleDirty||worldDirty||pendingMaster()||sheetDirty){e.preventDefault();e.returnValue=''}};
$('file').onchange=async()=>{
 const file=$('file').files[0];if(!file)return;
 $('sample').value=(await file.slice(0,140000).text()).slice(0,30000);
 $('status').textContent='読み込みました。分析する範囲を確認してください。';
};
function show(parent,tag,text){const el=document.createElement(tag);el.textContent=text;parent.append(el);return el}
function value(r){return r?r.value+(r.target?'　→ '+r.target:''):'未登録'}
async function run(path,body,done,status=$('status')){
 const controls=document.querySelectorAll('#forms textarea,#forms button,#forms input,#saveIntro');controls.forEach(e=>e.disabled=true);
 status.textContent='処理中です…';
 try{
 const data=await portalRequest(path,body);
 status.textContent='';done(data);
 }catch(e){status.textContent=e.message}
 finally{controls.forEach(e=>e.disabled=false)}
}
$('analyze').onclick=()=>run('/style',{text:$('sample').value},d=>{
 $('notes').value=d.notes;styleDirty=true;$('status').textContent='分析結果を確認し、必要な箇所を編集してください。まだ保存されていません。';
});
$('save').onclick=()=>run('/style-save',{text:$('notes').value},()=>{model.notes=$('notes').value.trim();styleDirty=false;$('status').textContent='文体の指定を更新しました。'});

$('trialSummary').onclick=()=>{
 const lines=$('trialLines');
 if(lines.value.trim()&&!confirm('現在のあらすじ案を新しい提案で置き換えますか？'))return;
 run('/outline/preview',{...plan(),mode:'summary'},data=>{
  const box=$('trialChoices'),status=$('trialStatus');
  box.replaceChildren();lines.value='';
  const drafts=data.choices.map(items=>items.map((x,i)=>(i+1)+'. '+x).join('\n'));
  let selected=-1;
  data.choices.forEach((items,i)=>{
   const card=show(box,'article','');
   show(card,'h3','案 '+(i+1));
   const list=show(card,'ol','');
   for(const item of items)show(list,'li',item);
   control(card,'案 '+(i+1)+' を選択',()=>{
    if(selected>=0)drafts[selected]=lines.value;
    else if(lines.value.trim()&&!confirm('入力内容を選択した案で置き換えますか？'))return;
    selected=i;lines.value=drafts[i];
    Array.from(box.children).forEach((c,j)=>c.setAttribute('data-selected',String(i===j)));
    status.textContent='案 '+(i+1)+' を選択しました。下の欄で編集できます。';
   });
  });
  status.textContent='3案の中から1つ選んでください。';
 },$('trialStatus'));
};
$('trialOpening').onclick=()=>{
 const opening=$('trialLines').value.trim().split('\n')[0].replace(/^(?:[-*・•]|\d+[.、)．])\s*/,'').trim();
 const style=$('trialStyle').value.trim(),status=$('trialStatus');
 if(!opening){status.textContent='先にあらすじを生成するか、冒頭の場面を入力してください。';return}
 run('/outline/preview',{...plan(),events:[],mode:'opening',opening,style},data=>{
  const box=$('trialResults'),card=show(box,'article','');
  show(card,'h3','試し書き '+box.children.length+'　'+Array.from(data.text).length+'字');
  show(card,'small',opening+'\n'+(style||'登録済みの文体・執筆指示を使用'));
  show(card,'p',data.text);
  card.scrollIntoView({block:'nearest'});
 },status);
};
$('trialWrite').onclick=()=>{
 const status=$('trialStatus');
 const items=$('trialLines').value.split('\n').map(x=>x.trim().replace(/^(?:[-*・•]|\d+[.、)．])\s*/,'').trim()).filter(Boolean);
 if(!items.length||items.length>5){status.textContent='採用するあらすじを1〜5項目で入力してください。';return}
 if(!confirm('第'+episode+'話を次の内容で執筆し、別稿として保存しますか？\n\n'+items.map((x,i)=>(i+1)+'. '+x).join('\n')))return;
 run('/outline/write',{...plan(),events:[],items,style:$('trialStyle').value.trim()},draft=>{
  model.drafts.unshift({...draft,date:new Date().toISOString()});indexData();
  $('trialSaved').innerHTML=link(path('draft',draft.id),'第'+draft.episode+'話の本稿を開く');
  status.textContent='原稿に保存しました。';
 },status);
};
