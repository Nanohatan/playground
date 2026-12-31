// Work-wide planning stays separate from the episode editor's unsaved state.
let plotMode=model.structure?'sheet':'episode',sheetDirty=false,beatIndex=0;
const sheet=model.structure?JSON.parse(JSON.stringify(model.structure)):null;
const beatPairs=[14,13,10,5,5,3,12,8,10,8,11,10,6,1,0];
const actName=i=>i<5?'第1幕　日常と発端':i<12?'第2幕　挑戦と代償':'第3幕　決着と変化';
const beatNumber=i=>String(i+1).padStart(2,'0');
function plotPage(mode){
 plotMode=mode;
 for(const name of ['sheet','episode','trial'])$(name+'Tab').setAttribute('aria-pressed',String(name===mode));
 $('sheetPage').hidden=mode!=='sheet';
 $('episodePage').hidden=mode==='sheet';
 $('episodeEvents').hidden=mode==='trial';
 $('trial').hidden=mode!=='trial';
 if(mode==='sheet'&&sheet)drawSheet();
 $('writerPicker').hidden=mode==='sheet';
 if(mode!=='sheet')drawEpisodeContext();
}
for(const name of ['sheet','episode','trial'])$(name+'Tab').onclick=()=>plotPage(name);
$('toTrial').onclick=()=>{plotPage('trial');$('trial').scrollIntoView({block:'start'})};
function drawEpisodeContext(){
 const list=$('savedEpisodes');list.replaceChildren();
 show(list,'option','保存済みの話').value='';
 for(const key of Object.keys(model.plans))show(list,'option','第'+key+'話　'+model.plans[key].goal.slice(0,24)).value=key;
 const box=$('activeBeats');box.replaceChildren();
 if(!model.structure)return;
 if(sheetDirty)show(box,'p','全体構成に未保存の変更があります。生成には保存済みの内容を使います。');
 model.structure.beats.forEach((b,i)=>{
  if(!b.start||episode<b.start||episode>(b.end||b.start)||!b.text.trim())return;
  const row=show(box,'div','');
  control(row,model.beatInfo[i][0],()=>{beatIndex=i;plotPage('sheet')}).className='ghost';
  show(row,'span',b.text);
 });
}
function jumpEpisode(n){
 if(n!==episode){$('episode').value=n;loadPlan()}
 plotPage('episode');
 $('episodeTab').scrollIntoView({block:'nearest'});
}
$('savedEpisodes').onchange=()=>{if($('savedEpisodes').value)jumpEpisode(Number($('savedEpisodes').value))};
function beatRange(b){return b.start?'第'+b.start+(b.end&&b.end!==b.start?'〜'+b.end:'')+'話':'未割当'}
function markSheet(){
 sheetDirty=true;
 $('sheetState').textContent='未保存';
 $('sheetStatus').textContent='';
 drawBeatList();
}
function pickBeat(i){
 beatIndex=i;drawBeatList();drawInspector();
 if(matchMedia('(max-width:1000px)').matches)$('beatInspector').scrollIntoView({block:'start'});
}
function drawBeatList(){
 const list=$('beatList'),track=$('beatTrack'),top=list.scrollTop;
 list.replaceChildren();track.replaceChildren();
 $('beatCount').textContent=sheet.beats.filter(b=>b.text.trim()).length+' / 15 記入済み';
 sheet.beats.forEach((b,i)=>{
  const name=model.beatInfo[i][0],filled=!!b.text.trim();
  if([0,5,12].includes(i))show(list,'h3',actName(i));
  const step=control(track,beatNumber(i),()=>pickBeat(i));
  step.setAttribute('aria-label',name+(filled?' 記入済み':' 空欄'));
  step.title=name;
  const row=control(list,'',()=>pickBeat(i));
  for(const el of [step,row]){
   el.className=filled?'filled':'';
   el.setAttribute('aria-pressed',String(i===beatIndex));
  }
  show(row,'span',beatNumber(i));
  show(row,'strong',name);
  show(row,'span',(filled?'✓ ':'')+(b.start||filled?beatRange(b):'未記入'));
  if(filled)show(row,'small',b.text);
 });
 list.scrollTop=top;
}
function linkedPlans(){
 const box=$('linkedPlans'),b=sheet.beats[beatIndex];box.replaceChildren();
 for(const [n,plan] of Object.entries(model.plans)){
  if(b.start&&n>=b.start&&n<=(b.end||b.start))control(box,'第'+n+'話　'+(plan.goal||'目的未入力'),()=>jumpEpisode(+n)).className='ghost';
 }
}
function drawInspector(){
 const b=sheet.beats[beatIndex],[name,pos,q]=model.beatInfo[beatIndex];
 $('beatAct').textContent=actName(beatIndex);
 $('beatPos').textContent='位置の目安　'+pos;
 $('beatName').textContent=beatNumber(beatIndex)+'　'+name;
 $('beatQuestion').textContent=q;
 $('beatText').value=b.text;
 $('beatStart').value=b.start||'';$('beatEnd').value=b.end||'';
 const pair=$('beatPair'),i=beatPairs[beatIndex];pair.replaceChildren();
 control(pair,'見比べる　'+model.beatInfo[i][0]+' ↗',()=>pickBeat(i)).className='ghost';
 show(pair,'p',sheet.beats[i].text||model.beatInfo[i][2]);
 $('beatNext').textContent=beatIndex===14?'冒頭へ戻る':'次のビート →';
 linkedPlans();
}
function drawSheet(){
 const fields=$('coreFields');fields.replaceChildren();
 model.coreLabels.forEach((label,i)=>{
  const field=show(show(fields,'label',label),'textarea','');
  field.rows=2;field.maxLength=500;field.value=sheet.core[i];
  field.oninput=()=>{sheet.core[i]=field.value;markSheet()};
 });
 $('sheetTotal').value=sheet.total||'';
 $('sheetState').textContent=sheetDirty?'未保存':sheet.revision?'保存済み':'新規';
 drawBeatList();drawInspector();
}
$('mapBeats').onclick=()=>{
 const total=sheet.total;
 if(!Number.isInteger(total)||total<1||total>9999){
  $('sheetStatus').textContent='予定話数を1〜9999で入力してください。';$('sheetTotal').focus();return;
 }
 const position=p=>Math.max(1,Math.ceil(p*total/100));
 let count=0;
 sheet.beats.forEach((b,i)=>{
  if(b.start||b.end)return;
  const [start,end]=model.beatInfo[i][1].match(/\d+/g).map(Number);
  b.start=position(start);
  b.end=end&&position(end)>b.start?position(end):0;
  count++;
 });
 if(count){markSheet();drawInspector()}
 $('sheetStatus').textContent=count?count+'件を等しい長さの話と仮定して割り当てました。範囲を確認して保存してください。':'すべて割り当て済みです。';
};
$('sheetTotal').oninput=()=>{sheet.total=Number($('sheetTotal').value);markSheet()};
$('beatNext').onclick=()=>pickBeat((beatIndex+1)%15);
$('beatText').oninput=()=>{sheet.beats[beatIndex].text=$('beatText').value;markSheet()};
for(const key of ['start','end']){
 const field=key==='start'?$('beatStart'):$('beatEnd');
 field.oninput=()=>{sheet.beats[beatIndex][key]=Number(field.value);markSheet();linkedPlans()};
}
$('openBeat').onclick=()=>{
 const n=sheet.beats[beatIndex].start;
 if(!Number.isInteger(n)||n<1||n>9999){$('beatStart').focus();return}
 jumpEpisode(n);
};
$('saveSheet').onclick=()=>run('/structure/save',sheet,data=>{
 model.structure=data;sheet.revision=data.revision;sheetDirty=false;
 $('sheetState').textContent='保存済み';drawEpisodeContext();
},$('sheetStatus'));
$('reloadSheet').onclick=()=>{if(!sheetDirty||confirm('全体構成の未保存の変更を破棄しますか？')){
 run('/structure/load',{},data=>{
  model.structure=data;Object.assign(sheet,JSON.parse(JSON.stringify(data)));
  sheetDirty=false;$('sheetResults').hidden=true;drawSheet();
 },$('sheetStatus'));
}};
function proposeStructure(target=0,review=false){
 const panel=$('sheetResults');
 if(panel.hidden===false&&!confirm('表示中の提案・点検結果を置き換えますか？'))return;
 const before=sheet.beats.map(b=>b.text);
 return run(review?'/structure/review':'/structure/suggest',{...sheet,target},data=>{
  panel.replaceChildren();panel.hidden=false;
  const top=show(panel,'div','');top.className='row';
  show(top,'strong',review?'構成の点検結果':'構成案　採用後に全体構成を保存してください');
  control(top,'閉じる',()=>panel.hidden=true).className='ghost';
  if(review)show(panel,'p',data.review);
  else{
   const picks=[];
   for(const item of data.items){
    const i=item.id-1,row=show(panel,'div','');row.className='beatProposal';
    const check=show(row,'input','');check.type='checkbox';check.checked=true;
    check.setAttribute('aria-label',model.beatInfo[i][0]+'を採用');
    const body=show(row,'div','');show(body,'strong',beatNumber(i)+'　'+model.beatInfo[i][0]);
    if(before[i])show(body,'p','現在　'+before[i]);
    show(body,'p',item.text);picks.push({i,check,item});
   }
   control(panel,'選択した案を反映',()=>{
    const chosen=picks.filter(x=>x.check.checked);
    if(!chosen.length){$('sheetStatus').textContent='採用する案にチェックしてください。';return}
    if(chosen.some(x=>sheet.beats[x.i].text!==before[x.i])){
     $('sheetStatus').textContent='提案後に編集した項目があります。選択を外すか再提案してください。';return;
    }
    for(const x of chosen)sheet.beats[x.i].text=x.item.text;
    panel.hidden=true;markSheet();pickBeat(chosen[0].i);
   });
  }
  panel.scrollIntoView({block:'nearest'});
 },$('sheetStatus'));
}
$('fillSheet').onclick=()=>proposeStructure();
$('beatSuggest').onclick=()=>proposeStructure(beatIndex+1);
$('reviewSheet').onclick=()=>proposeStructure(0,true);
