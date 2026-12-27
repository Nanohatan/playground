let discussion=null,threadBusy=false;
const threadControls=['threadList','newThread','threadQuestion','sendThread','makePlan','includeDrafts'];
function lockThread(busy){
 threadBusy=busy;
 $('applyTools').inert=$('planScroll').inert=busy;
 for(const id of threadControls)$(id).disabled=busy;
 $('makePlan').disabled=busy||!discussion?.turns.length;
}
function renderPlan(){
 const box=$('changePlan'),plans=discussion.plans;
 box.replaceChildren();$('applyTools').hidden=true;
 $('planPriority').hidden=$('planVersion').hidden=!plans.length;
 if(!plans.length){show(box,'p','方針を相談したら「変更計画を作成」で影響箇所を調べられます。');return}
 const index=Number($('planVersion').value),plan=plans[index];
 const latest=index===plans.length-1&&!discussion.stale&&plan.turn===discussion.turns.length;
 const editable=latest&&!plan.applied;
 if(editable&&plan.items.length){$('applyTools').hidden=false;selectionCountPlan()}
 if(plan.applied){
  show(box,'b','適用済み '+plan.applied.length+'件');
  show(box,'p','適用前のバックアップ　'+plan.backup);
  if(plan.verification)show(box,'p',plan.verification).className='verified';
  if(index===plans.length-1&&!discussion.stale)control(box,'AIで整合性を再検証',()=>submitPlan('verify'));
 }
 show(box,'small',plan.includeText?'原稿を含む調査':'原稿を除いた調査');
 if(index!==plans.length-1||discussion.stale||plan.turn!==discussion.turns.length)
  show(box,'p','過去の計画です。最新の相談と資料で再作成できます。').className='warning';
 if(plan.request)show(box,'p','追加の希望　'+plan.request);
 if(plan.questions.length){
  show(box,'h3','未解決の確認事項');
  const list=show(box,'ul','');
  for(const q of plan.questions)show(list,'li',q);
 }
 const levels=['必須','要相談','任意'];
 show(box,'b',levels.map(k=>k+' '+plan.items.filter(x=>x.priority===k).length+'件').join('　'));
 const filter=$('planPriority').value;
 for(const level of levels){
  if(filter&&filter!=='すべて'&&filter!==level)continue;
  for(const item of plan.items.filter(x=>x.priority===level)){
   const src=item.source,card=show(box,'article','');
   show(card,'small',level+'　／　'+src.kind+(src.line?'　'+src.line+'行目':''));
   const url=src.subject&&records.has(src.subject)?route(src.subject):src.draft?path('draft',src.draft):src.episode?path('plot',src.episode):null;
   if(url)show(card,'a',src.title).href=url;
   else show(card,'strong',src.title);
   if(src.draft)show(card,'small',src.draft);
   show(card,'p','変更前　'+item.before).className='old';
   const i=plan.items.indexOf(item);
   const applied=plan.applied?.find(x=>x.index===i);
   if(editable)editPlanItem(card,item,i);
   else{
    show(card,'p',(applied?'反映済み　':plan.applied?'未採用　':'変更案　')+(applied?.after??item.after)).className='new';
    if(applied?.relationType)show(card,'p','関係の種類　'+applied.relationType);
    if(applied?.subject)show(card,'p',[applied.entityKind,applied.subject,applied.predicate].join(' ／ '));
   }
   show(card,'p',item.reason);
   if(item.related.length){
    const more=show(card,'details','');show(more,'summary','関連箇所の候補 '+item.related.length+'件');
    for(const hit of item.related)show(more,'p',hit);
   }
  }
 }
}
function renderDiscussion(){
 const chat=$('threadChat'),versions=$('planVersion');
 chat.replaceChildren();versions.replaceChildren();
 if(!discussion.turns.length)show(chat,'p','変えたい設定と、残したい要素を教えてください。まだ方針が決まっていなくても相談できます。');
 for(const turn of discussion.turns){
  show(chat,'b','あなた');show(chat,'p',turn.question);
  show(chat,'b','Codex');show(chat,'small',turn.includeText?'　原稿あり':'　原稿なし');show(chat,'p',turn.reply);
 }
 chat.scrollTop=chat.scrollHeight;
 discussion.plans.forEach((p,i)=>show(versions,'option','第'+(i+1)+'版').value=i);
 versions.value=String(discussion.plans.length-1);
 $('planPriority').value='すべて';
 $('makePlan').textContent=discussion.plans.length?'計画を再作成':'変更計画を作成';
 renderPlan();$('planScroll').scrollTop=0;
}
async function threadAction(action,id){
 if(threadBusy)return;
 const input=$('threadQuestion'),status=$('threadStatus'),select=$('threadList');
 if(action==='chat'&&!input.value.trim()){status.textContent='相談内容を入力してください。';return}
 if(action==='load'&&planEdits.size&&!confirm('選択と未反映の編集を破棄して続けますか？')){
  select.value=discussion?.id||'';return;
 }
 if(action==='load'&&input.value.trim()&&!confirm('未送信の入力を破棄しますか？')){
  select.value=discussion?.id||'';return;
 }
 if((action==='chat'||action==='plan')&&pendingDraft()){
  status.textContent='未保存の原稿があります。保存状態を確認してください。';return;
 }
 lockThread(true);status.textContent=action==='plan'?'影響箇所を確認中…':action==='chat'?'回答を待っています…':'読み込み中…';
 try{
  if(action==='init'){
   const {threads}=await portalRequest('/consult/list');
   select.replaceChildren();show(select,'option','新しい相談').value='';
   for(const t of threads)show(select,'option',t.title).value=t.id;
   id=threads[0]?.id||'';action='load';
  }
  if(action==='load'){
   discussion=id?await portalRequest('/consult/load',{id}):{turns:[],plans:[],revision:0};
   $('includeDrafts').checked=false;
  }else{
   const fresh=!discussion.id;
   discussion=await portalRequest('/consult/'+action,{id:discussion.id,revision:discussion.revision,
    question:input.value.trim(),includeText:$('includeDrafts').checked,edits:[...planEdits.values()]});
   if(fresh)show(select,'option',discussion.title).value=discussion.id;
  }
  planEdits.clear();$('applyStatus').textContent='';select.value=discussion.id||'';input.value='';renderDiscussion();status.textContent='';
 }catch(e){status.textContent=e.message;select.value=discussion?.id||''}
 finally{lockThread(false);$('sendThread').disabled=!discussion}
}
function openConsultation(){if(!discussion)threadAction('init')}
$('threadList').onchange=()=>threadAction('load',$('threadList').value);
$('newThread').onclick=()=>threadAction('load','');
$('sendThread').onclick=()=>threadAction('chat');
$('makePlan').onclick=()=>threadAction('plan');
$('planPriority').onchange=$('planVersion').onchange=renderPlan;
$('threadQuestion').onkeydown=e=>{
 if(!e.isComposing&&e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();$('sendThread').click()}
};

const planEdits=new Map();
function chosenEdits(){
 return [...planEdits.values()].filter(x=>x.checked).map(({checked,...edit})=>edit);
}
function selectionCountPlan(){
 const count=chosenEdits().length;
 $('applyCount').textContent='全分類で '+count+'件選択';
 $('showApply').disabled=!count;
}
function editPlanItem(card,item,index){
 const src=item.source,edit=planEdits.get(index)||{index,after:item.after,checked:false};
 const line=show(card,'label',''),check=show(line,'input','');
 check.type='checkbox';check.checked=edit.checked;show(line,'strong','反映する');
 const update=()=>{edit.checked=check.checked;planEdits.set(index,edit);selectionCountPlan()};
 check.onchange=update;
 function field(name,title,options){
  const label=show(card,'label',title);
  const el=show(label,options?'select':name==='after'?'textarea':'input','');
  if(options)for(const option of options)show(el,'option',option).value=option;
  if(name==='after')el.rows=4;
  el.value=edit[name]||'';
  el.oninput=()=>{edit[name]=el.value;update()};
 }
 if(src.kind==='新規設定'){
  edit.subject??=src.subject||'';
  edit.predicate??=src.predicate||'';
  edit.entityKind??=src.entityKind||'世界';
  field('entityKind','分類',['人物','場所','物','世界','事件','伏線']);
  field('subject','項目名');field('predicate','属性名');
 }
 if(src.kind==='関係'){
  const types=model.relation_types.filter(x=>src.relation_id||x.from_attribute).map(x=>x.name);
  edit.relationType??=types.includes(src.suggestedType)?src.suggestedType:item.before.split('（')[0];
  field('relationType','関係の種類（相手・期間は維持）',types);
 }
 field('after',src.kind==='関係'?'変更後の関係の説明':'変更後の文章');
}
$('showApply').onclick=()=>{
 const box=$('applyDiff'),plan=discussion.plans.at(-1);
 box.replaceChildren();
 for(const edit of chosenEdits()){
  const item=plan.items[edit.index],card=show(box,'article','');
  show(card,'h3',item.priority+'　'+item.source.title);
  if(edit.subject)show(card,'p',[edit.entityKind,edit.subject,edit.predicate].join(' ／ '));
  if(edit.relationType)show(card,'p','関係の種類　'+edit.relationType);
  const parts=diffParts(item.before,edit.after);
  for(const [tag,caption] of [['del','変更前'],['ins','変更後']]){
   show(card,'small',caption);
   const p=show(card,'p','');
   for(const [kind,text] of parts)if(text&&(kind==='same'||kind===tag))show(p,kind==='same'?'span':kind,text);
  }
 }
 $('applyDialog').showModal();$('applyDialog').scrollTop=0;
};
$('cancelApply').onclick=()=>$('applyDialog').close();
$('confirmApply').onclick=()=>{$('applyDialog').close();return submitPlan('apply')};
async function submitPlan(action){
 if(threadBusy)return;
 const status=$('applyStatus'),applying=action==='apply';
 if(applying&&(pendingDraft()||dirty||styleDirty||worldDirty)){
  status.textContent='未保存の原稿・プロット・文体・設定案を確認してください。';return;
 }
 lockThread(true);
 status.textContent=applying?'バックアップを作成して反映中…':'整合性を確認中…';
 const request=op=>portalRequest('/consult/'+op,{id:discussion.id,revision:discussion.revision,
  version:discussion.plans.length-1,...(op==='apply'?{selection:chosenEdits(),confirm:true}:{})});
 let saved=false;
 try{
  if(applying){
   discussion=await request('apply');saved=true;planEdits.clear();
   for(const edit of discussion.plans.at(-1).applied){
    const src=discussion.plans.at(-1).items[edit.index].source;
    if(src.draft){const s=sessions.get(src.draft);if(s&&s.text===s.saved&&!s.saving)sessions.delete(src.draft)}
    if(src.episode===episode&&!dirty)episode=0;
   }
   renderDiscussion();editName=null;await refreshData();
   status.textContent='適用しました。';
  }
  if(!applying||$('verifyAfter').checked){
   status.textContent=(saved?'適用済み。':'')+'AIで整合性を確認中…';
   discussion=await request('verify');renderDiscussion();
   status.textContent='再検証が完了しました。';
  }
 }catch(e){status.textContent=(saved?'変更は適用済みです。':'')+e.message}
 finally{lockThread(false)}
}
