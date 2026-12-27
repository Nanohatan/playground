let report=null,reviewing=null,analysisBusy=false;
const selectedChanges=new Set();
function updateSelection(){
 const count=selectedChanges.size;
 $('selectionTotal').textContent=count+'件選択';
 $('approveChanges').disabled=$('rejectChanges').disabled=analysisBusy||!count;
}
function drawAnalysis(data){
 report=data;selectedChanges.clear();updateSelection();
 const body=$('analysisBody'),runs=$('analysisRuns');
 body.replaceChildren();runs.replaceChildren();
 $('analysisActions').hidden=true;
 runs.hidden=!data.runs.length;
 for(const [index,run] of data.runs.entries()){
  const option=show(runs,'option','分析 '+(data.runs.length-index)+' ・ '+new Date(run.date.replace(' ','T')+'Z').toLocaleString('ja-JP'));
  option.value=run.id;option.selected=run.id===data.run;
 }
 $('analyzeDraft').textContent=data.run?'再分析する':'分析する';
 if(!data.run){show(body,'p','まだ分析結果がありません。');return}
 if(data.stale)show(body,'p','分析後に原稿または設定が変わりました。再分析してから反映してください。').className='warning';
 for(const [title,items] of [['整合性の確認',data.conflicts],['文章・構成のレビュー',data.review]]){
  show(body,'h3',title+'　'+items.length+'件');
  if(!items.length)show(body,'small','今回の指摘はありません。');
  const list=show(body,'ul','');
  for(const item of items)show(list,'li',item);
 }
 show(body,'h3','設定候補　'+data.changes.length+'件');
 if(data.skipped)show(body,'small','原文で引用を確認できない候補や形式が合わない候補を'+data.skipped+'件除外しました。');
 if(data.changes.length)show(body,'p','関連箇所は確認用です。選んだ設定だけを更新し、原稿とプロットは変更しません。');
 data.changes.forEach((item,i)=>{
  const c=item.change,card=show(body,'article','');
  const header=show(card,'label','');
  if(item.status==='pending'&&!data.stale){
   $('analysisActions').hidden=false;
   const check=show(header,'input','');check.type='checkbox';
   check.onchange=()=>{if(check.checked)selectedChanges.add(i);else selectedChanges.delete(i);updateSelection()};
  }
  show(header,'strong',c.subject+' ／ '+label(c.predicate));
  show(header,'small',{pending:'提案中',applied:'適用済み',rejected:'却下済み'}[item.status]);
  show(card,'p','変更前　'+(item.before??'未登録')).className='old';
  show(card,'p','提案　'+c.value).className='new';
  show(card,'blockquote',item.line+'行目　'+item.quote);
  if(!data.stale)control(card,'本文で確認',()=>{
   const field=$('prose'),pos=field.value.indexOf(item.quote);
   if(pos<0)return;
   $('analysisDialog').close();field.focus();field.setSelectionRange(pos,pos+item.quote.length);
   selectionCount();
  }).className='ghost';
  if(item.related.length){
   const details=show(card,'details','');show(details,'summary','関連箇所の候補　'+item.related.length+'件');
   for(const hit of item.related)show(details,'p',hit);
  }
 });
}
async function reviewRequest(action,extra={}){
 if(analysisBusy)return;
 const s=reviewing,status=$('analysisStatus');
 if(s!==current||s.saving||s.text!==s.saved){status.textContent='保存が終わってから開き直してください。';return}
 analysisBusy=true;
 $('analyzeDraft').disabled=$('analysisRuns').disabled=true;
 $('analysisBody').inert=true;updateSelection();
 status.textContent=action==='run'?'設定を抽出し、整合性と文章を確認中…':'処理中…';
 try{
  const data=await portalRequest('/analysis/'+action,{id:s.id,version:s.version,...extra});
  if(extra.decision==='apply'){
   editName=null;await refreshData();
  }
  if(reviewing!==s||s!==current)return;
  drawAnalysis(data);
  status.textContent=extra.decision==='apply'?'選択した設定を反映しました。再分析すると変更後の内容を確認できます。':
   extra.decision==='reject'?'選択した候補を却下しました。':'';
 }catch(e){status.textContent=e.message;if(report?.run)$('analysisRuns').value=report.run}
 finally{
  analysisBusy=false;$('analyzeDraft').disabled=$('analysisRuns').disabled=false;
  $('analysisBody').inert=false;updateSelection();
 }
}
$('reviewDraft').onclick=async()=>{
 if(analysisBusy){$('status').textContent='分析の完了後にもう一度開いてください。';return}
 const s=current;
 if(s.text!==s.saved&&!s.saving)await saveText(s);
 if(current!==s||s.saving||s.text!==s.saved){$('status').textContent='原稿の保存状態を確認してください。';return}
 reviewing=s;report=null;
 $('analysisTitle').textContent='第'+s.episode+'話　原稿レビュー';
 $('analysisBody').replaceChildren();$('analysisRuns').replaceChildren();$('analysisActions').hidden=true;
 $('analysisDialog').showModal();await reviewRequest('load');
};
$('closeAnalysis').onclick=()=>$('analysisDialog').close();
$('analyzeDraft').onclick=()=>reviewRequest('run');
$('analysisRuns').onchange=()=>reviewRequest('load',{run:$('analysisRuns').value});
function chooseChanges(decision){
 if(!selectedChanges.size||!report?.run)return;
 if(!confirm('選択した'+selectedChanges.size+'件を'+(decision==='apply'?'確定設定に反映':'却下')+'しますか？'))return;
 return reviewRequest('decide',{run:report.run,indices:[...selectedChanges],decision});
}
$('approveChanges').onclick=()=>chooseChanges('apply');
$('rejectChanges').onclick=()=>chooseChanges('reject');
