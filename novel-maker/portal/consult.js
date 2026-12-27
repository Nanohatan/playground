let discussion=null,threadBusy=false;
const threadControls=['threadList','newThread','threadQuestion','sendThread','makePlan','includeDrafts'];
function lockThread(busy){
 threadBusy=busy;
 for(const id of threadControls)$(id).disabled=busy;
 $('makePlan').disabled=busy||!discussion?.turns.length;
}
function renderPlan(){
 const box=$('changePlan'),plans=discussion.plans;
 box.replaceChildren();
 $('planPriority').hidden=$('planVersion').hidden=!plans.length;
 if(!plans.length){show(box,'p','方針を相談したら「変更計画を作成」で影響箇所を調べられます。');return}
 const index=Number($('planVersion').value),plan=plans[index];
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
   const url=src.subject?route(src.subject):src.draft?path('draft',src.draft):src.episode?path('plot',src.episode):null;
   if(url)show(card,'a',src.title).href=url;
   else show(card,'strong',src.title);
   if(src.draft)show(card,'small',src.draft);
   show(card,'p','変更前　'+item.before).className='old';
   show(card,'p','変更案　'+item.after).className='new';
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
    question:input.value.trim(),includeText:$('includeDrafts').checked});
   if(fresh)show(select,'option',discussion.title).value=discussion.id;
  }
  select.value=discussion.id||'';input.value='';renderDiscussion();status.textContent='';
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
