let evaluation=null,feedbackBusy=false,gesture=null;
function pendingMaster(){
 return evaluation&&$('masterBody').value!==evaluation.body;
}
async function feedbackTask(task){
 if(feedbackBusy)return;
 feedbackBusy=true;
 $('feedbackGrid').inert=true;
 $('feedbackStatus').textContent='処理中…';
 try{
  const message=await task();
  $('feedbackStatus').textContent=message||'';
 }catch(error){$('feedbackStatus').textContent=error.message}
 finally{feedbackBusy=false;$('feedbackGrid').inert=false}
}
function openFeedback(){
 if(feedbackBusy)return;
 const project=model.projectId;
 if(evaluation?.project!==project)evaluation=null;
 $('feedbackGrid').hidden=true;
 return feedbackTask(async()=>{
  const data=await portalRequest('/feedback/load');
  $('feedbackGrid').hidden=false;
  const old=evaluation;
  const kept=old&&$('masterBody').value!==old.body;
  evaluation={...data,project,undo:null};
  if(!kept)$('masterBody').value=data.body;
  if(kept&&old.revision!==data.revision){
   evaluation.revision=old.revision;
   evaluation.body=old.body;
  }
  const select=$('sampleDraft');
  select.replaceChildren();
  show(select,'option','すべての試作').value='';
  const ids=new Set(data.cards.map(c=>c.draft));
  for(const id of ids){
   const doc=model.drafts.find(d=>d.id===id);
   show(select,'option',doc?draftTitle(doc)+' ・ '+id:id).value=id;
  }
  select.value='';$('sampleFilter').value='0';
  drawFeedback();masterState();
  if(kept&&old.revision!==data.revision)return '別の画面で更新されました。編集内容をコピーして再読み込みしてください。';
  if(kept)return '未適用の編集を保持しています。';
 });
}
function masterState(){
 const state=evaluation.body?'適用中':'未設定';
 $('masterState').textContent=$('masterBody').value===evaluation.body?state:'未適用の編集があります';
}
function drawFeedback(index=0){
 $('resumeSample').hidden=true;
 const s=evaluation,filter=$('sampleFilter').value,id=$('sampleDraft').value;
 const cards=s.cards.filter(c=>!id||c.draft===id);
 s.queue=cards.filter(c=>filter==='all'||String(c.vote)===filter);
 s.index=index>=s.queue.length?0:index;
 s.current=s.queue[s.index];
 const count=v=>cards.filter(c=>c.vote===v).length;
 $('voteCounts').textContent='未評価 '+count(0)+'　あり '+count(1)+'　なし '+count(-1);
 $('undoVote').hidden=!s.undo;
 $('suggestMaster').disabled=!s.cards.some(c=>c.vote);
 $('sampleArea').hidden=!s.current;
 $('noSample').textContent=s.current?'':!cards.length?'評価できる本文がありません。原稿に本文を保存してください。':
  filter==='0'?'評価が完了しました。判定を絞り込むと見直せます。':'該当する評価はありません。';
 gesture=null;
 if(!s.current)return;
 const c=s.current;
 $('sampleSource').href=path('draft',c.draft);
 const doc=model.drafts.find(d=>d.id===c.draft);
 $('sampleSource').textContent=(doc?draftTitle(doc):c.draft)+' ・ '+(s.index+1)+' / '+s.queue.length+'　'+(c.vote===1?'あり':c.vote===-1?'なし':'未評価');
 $('samplePassage').textContent=c.text;
 $('voteNote').value=c.note;
 $('voteClear').hidden=!c.vote;
 $('voteDetails').open=!!c.note;
}
$('sampleDraft').onchange=$('sampleFilter').onchange=()=>drawFeedback();
function readingStart(){
 if(!$('feedbackPage').hidden)$('voteCounts').scrollIntoView({block:'start'});
}
$('resumeSample').onclick=()=>{drawFeedback();readingStart()};
$('voteSkip').onclick=()=>{
 if(evaluation.queue.length>1)drawFeedback(evaluation.index+1);
 else{
  $('sampleArea').hidden=true;
  $('resumeSample').hidden=false;
  $('noSample').textContent='判定を変えずにスキップしました。';
 }
 readingStart();
};
function ratePassage(vote,undo=false){
 const s=evaluation,c=undo?s.undo?.card:s.current;
 if(!c||feedbackBusy)return;
 const next=undo?s.undo.before:{vote,note:vote?$('voteNote').value.trim():''};
 return feedbackTask(async()=>{
  await portalRequest('/feedback/vote',{key:c.key,...next});
  s.undo=undo?null:{card:c,before:{vote:c.vote,note:c.note}};
  Object.assign(c,next);
  if(undo){
   $('sampleDraft').value='';$('sampleFilter').value=String(c.vote);
   drawFeedback(s.cards.filter(x=>x.vote===c.vote).indexOf(c));
  }else drawFeedback(s.index+Number(['all',String(c.vote)].includes($('sampleFilter').value)));
  readingStart();
 });
}
$('voteNo').onclick=()=>ratePassage(-1);
$('voteYes').onclick=()=>ratePassage(1);
$('voteClear').onclick=()=>ratePassage(0);
$('undoVote').onclick=()=>ratePassage(0,true);
$('samplePassage').onpointerdown=e=>{
 gesture=e.isPrimary&&e.button===0?e:null;
 if(gesture)e.currentTarget.setPointerCapture(e.pointerId);
};
$('samplePassage').onpointercancel=()=>gesture=null;
$('samplePassage').onpointerup=e=>{
 const start=gesture;gesture=null;
 if(!start||start.pointerId!==e.pointerId)return;
 const dx=e.clientX-start.clientX,dy=e.clientY-start.clientY;
 if(Math.abs(dx)>=60&&Math.abs(dx)>Math.abs(dy)*1.6)return ratePassage(dx>0?1:-1);
};
$('masterBody').oninput=masterState;
$('restoreMaster').onclick=()=>{$('masterBody').value=evaluation.body;masterState()};
$('suggestMaster').onclick=()=>{
 if($('masterBody').value!==evaluation.body&&!confirm('未適用の編集を新しい提案で置き換えますか？'))return;
 return feedbackTask(async()=>{
  const result=await portalRequest('/feedback/suggest');
  $('masterBody').value=result.body;masterState();
  return '提案を確認し、必要に応じて編集してください。';
 });
};
$('saveMaster').onclick=()=>feedbackTask(async()=>{
 const result=await portalRequest('/feedback/save',{body:$('masterBody').value,revision:evaluation.revision});
 Object.assign(evaluation,result);$('masterBody').value=result.body;masterState();
 return result.body?'次の執筆から適用します。':'執筆指針を解除しました。';
});
