// Game script interpreter. All offsets are textarea UTF-16 offsets.
function parseGame(source){
 const ops=[], scenes=new Map(), errors=[], media=new Set();
 let start=0, line=0, scene='', paragraph=null;
 function add(kind,text='',extra={}){
  const op={kind,text,start,line,scene,...extra};
  ops.push(op);
  return op;
 }
 function error(message,at=line){errors.push(at+'行　'+message)}
 for(const raw of source.split('\n')){
  line++;
  const s=raw.trim();
  let m;
  if(!s||s.startsWith('#')||s.startsWith('【')||s.startsWith('@')||s.startsWith('▶'))paragraph=null;
  if(s.startsWith('## ')){
   const [,id,title]=s.match(/^##\s+(\S+)(?:\s+(.+))?$/)||[];
   scene=id;
   if(scenes.has(id))error('イベントIDが重複 '+id);
   scenes.set(id,{id,title:title||id,start,index:ops.length,links:[],trigger:''});
   add('scene',id);
  }else if(s.startsWith('▶')){
   m=s.match(/^▶\s*(.+?)\s*→\s*([^\s{}]+)(?:\s+\{(!?)([^!{}\s]+)\})?$/);
   if(!m)error('選択肢は ▶ 行動 → ID {条件} の形式です');
   else add('choice',m[1],{to:m[2],negative:m[3]==='!',flag:m[4]});
  }else if(s.startsWith('@')){
   const [kind,...args]=s.slice(1).split(/\s+/), value=args.join(' ');
   if(['end','clear','hold'].includes(kind)?args.length:
      kind==='wait'?(!/^\d+(\.\d+)?$/.test(value)||Number(value)>60):
      ['jump','set','unset'].includes(kind)?args.length!==1||/[!{}]/.test(value):
      ['trigger','bg','char','sound'].includes(kind)?!value:true){
    error('未対応の命令または引数 '+s);
   }else{
    if(kind==='trigger'&&scene)scenes.get(scene).trigger=value;
    if(['bg','char','sound'].includes(kind)&&value!=='none')media.add(value);
    add(kind,value,kind==='jump'?{to:value}:{});
   }
  }else if(s&&!s.startsWith('#')&&!s.startsWith('【')){
   m=s.match(/^([^「」\n]{1,40})「(.*)」$/);
   if(m){paragraph=null;add('say',m[2],{speaker:m[1].trim()})}
   else if(paragraph)paragraph.text+='\n'+raw;
   else paragraph=add('say',raw);
  }
  start+=raw.length+1;
 }
 for(const op of ops){
  if(!op.to)continue;
  if(!scenes.has(op.to))error('移動先がありません '+op.to,op.line);
  scenes.get(op.scene)?.links.push(op);
 }
 return {ops,scenes,errors,media};
}

// Snapshots share unchanged flags and text. No external script evaluation.
function gameStep(script,previous={},index=0){
 const {ops}=script;
 let {flags=new Set(),bg='',char='',pages=null}=previous;
 let sound='';
 const visited=new Set();
 const result=(op,extra={})=>({op,next:index,flags,bg,char,pages,sound,...extra});
 while(index<ops.length){
  const op=ops[index];
  if(visited.has(index))return result(op,{error:'入力のない循環 '+op.scene});
  visited.add(index++);
  switch(op.kind){
   case 'set':case 'unset':
    flags=new Set(flags);
    if(op.kind==='set')flags.add(op.text);else flags.delete(op.text);
    break;
   case 'bg':bg=op.text;break;
   case 'char':char=op.text;break;
   case 'sound':sound=op.text;break;
   case 'clear':pages=null;break;
   case 'jump':index=script.scenes.get(op.to).index;break;
   case 'choice':{
    const choices=[];
    for(let item=op;item;item=ops[index]?.kind==='choice'?ops[index++]:null){
     if(!item.flag||flags.has(item.flag)!==item.negative)choices.push(item);
    }
    return result(op,choices.length?{choices}:{error:'選べる行動がありません'});
   }
   case 'say':pages={op,prev:pages};return result(op);
   case 'hold':pages=null;return result(op);
   case 'wait':case 'end':return result(op);
  }
 }
 return result({kind:'end',start:ops.at(-1)?.start||0,line:ops.at(-1)?.line||1});
}

const vn=(()=>{
 const field=$('prose'),pane=$('vn'),screen=$('vnScreen'),body=$('vnText');
 let session,script,history=[],files=new Map(),audio,priorHidden,auto=false,expanded=false;
 let timer,typing,refresh,finish,composing=false,compiled;
 const active=()=>session&&!pane.hidden;
 $('vnNew').onchange=()=>{
  $('vnTemplateRow').hidden=$('vnNew').value!=='game';
  $('vnTemplate').value='';
 };
 function template(){
  if($('vnNew').value!=='game'||!$('vnTemplate').value)return '';
  const samples={
   story:`## station 駅
@trigger 受付に話しかける
係員「お探しの傘は、何色ですか？」

私「赤です。柄に名前が入ってます」

係員は奥の傘を一本ずつ裏返した。

係員「……どれも、あなたのお名前です」
@end`,
   explore:`## gate 水門
@trigger 水門を調べる
▶ 管理室を調べる → office {!鍵}
▶ 水門を開ける → open {鍵}
▶ 引き返す → leave

## office 管理室
鍵を拾った。
@set 鍵
@jump gate

## open 開通
@unset 鍵
@set 開通
水が流れ始めた。
@end

## leave 帰路
村へ引き返した。
@end`,
   quest:`## town 広場
▶ 配達を引き受ける → accept {!受注}
▶ 港へ届ける → port {配達中}
▶ 報酬を受け取る → reward {報告待ち}
▶ 帰る → leave

## accept 店先
店主「この箱を港へ頼むよ」
@set 受注
@set 配達中
@jump town

## port 港
船長「助かった。店主によろしく」
@unset 配達中
@set 報告待ち
@jump town

## reward 店先
@unset 報告待ち
@set 完了
店主「ありがとう。これはお礼だよ」
@jump town

## leave 帰路
@end`
  };
  return '# 第'+$('draftNumber').value+'話　'+$('draftName').value+'\n\n'+samples[$('vnTemplate').value]+'\n';
 }
 const prefs=id=>'game:'+id;
 function saveSettings(){
  put(prefs(session.id),{mode:$('vnMode').value,style:$('vnStyle').value,size:$('vnSize').value,speed:$('vnSpeed').value});
 }
 function created(doc,source){
  put(prefs(doc.id),source?get(prefs(source.id),{}):{mode:$('vnNew').value});
 }
 function setAuto(on){
  auto=on;
  $('vnAuto').textContent=on?'自動停止':'自動';
  $('vnAuto').setAttribute('aria-pressed',String(on));
 }
 function stop(){
  clearTimeout(timer);clearInterval(typing);finish=null;
  audio?.pause();audio=null;
 }
 function expand(on){
  expanded=on;pane.classList.toggle('expanded',on);
  $('vnExpand').textContent=on?'縮小':'拡大';
 }
 function layout(chat){
  const game=$('vnMode').value==='game';
  pane.hidden=!game||chat;
  $('consult').hidden=game?!chat:priorHidden;
  $('splitter').hidden=pane.hidden&&$('consult').hidden;
  $('toggleConsult').textContent=game?(chat?'試読に戻る':'執筆相談'):priorHidden?'相談を開く':'相談を閉じる';
  $('writingDesk').classList.toggle('gameDesk',!pane.hidden);
  if(pane.hidden){stop();setAuto(false);expand(false)}
  else compile();
 }
 function close(){
  if(!session)return;
  if($('vnMode').value!=='game')priorHidden=!!$('consult').hidden;
  clearTimeout(refresh);stop();setAuto(false);expand(false);
  for(const url of files.values())URL.revokeObjectURL(url);
  files.clear();$('vnFiles').value='';
  session=null;script=null;history=[];
  $('vnMode').value='novel';layout(false);
 }
 function open(s){
  if(s===session)return;
  close();session=s;priorHidden=!!$('consult').hidden;
  const cfg=get(prefs(s.id),{});
  const gameSource=/^(?:# [^\n]*\r?\n)?【ゲームシナリオ】(?:\r?\n|$)/.test(s.text);
  $('vnMode').value=cfg.mode||(gameSource?'game':'novel');
  $('vnStyle').value=cfg.style||'adv';$('vnSize').value=cfg.size||'wide';$('vnSpeed').value=cfg.speed||'0';
  layout(false);
 }
 function toggleChat(){
  if($('vnMode').value!=='game')return false;
  layout(!pane.hidden);return true;
 }
 function alert(text){
  $('vnAlert').textContent=text;$('vnAlert').hidden=!text;
 }
 function goTo(op){
  if(!op)return;
  expand(false);
  field.focus();field.setSelectionRange(op.start,op.start);
  field.scrollTop=Math.max(0,(op.line-3)*parseFloat(getComputedStyle(field).lineHeight));
 }
 function compile(){
  clearTimeout(refresh);stop();setAuto(false);
  compiled=session.text;script=parseGame(compiled);history=[];
  const list=$('vnScenes');list.replaceChildren();
  show(list,'option','イベント一覧 ('+script.scenes.size+')').value='';
  for(const s of script.scenes.values()){
   show(list,'option',s.title+(s.trigger?' ・ '+s.trigger:'')).value=s.id;
  }
  $('vnFlow').replaceChildren();
  for(const s of script.scenes.values()){
   const row=show($('vnFlow'),'div','');
   const btn=show(row,'button',s.id+'　'+s.title);
   btn.className='ghost';btn.onclick=()=>goTo(script.ops[s.index]);
   if(s.trigger)show(row,'small','発生　'+s.trigger);
   for(const op of s.links){
    const link=show(row,'button',(op.kind==='choice'?op.text:'')+' → '+op.to+(op.flag?' {'+(op.negative?'!':'')+op.flag+'}':''));
    link.className='secondary';link.onclick=()=>goTo(op);
   }
  }
  $('vnAssets').textContent=[...script.media].map(name=>(files.has(name)?'✓ ':'未読込 ')+name).join(' ／ ');
  if(script.errors.length){
   render();alert(script.errors.join('\n'));return;
  }
  seek(0);
 }
 function edited(){
  if(!active())return;
  stop();setAuto(false);clearTimeout(refresh);
  refresh=setTimeout(()=>{if(active()&&!composing)compile()},100);
 }
 function seek(before){
  if(!active()||!script||script.errors.length)return;
  const ops=script.ops,pos=field.selectionStart||0;
  let index=ops.findLastIndex(op=>op.start<=pos);
  if(index<0)index=0;
  const scene=ops[index]?.scene;
  // Replay local context only. Never infer an answer at a branch.
  let from=script.scenes.get(scene)?.index||0;
  for(let i=from;i<index;i++)if(['choice','jump','end'].includes(ops[i].kind)&&ops[index].kind!=='choice')from=i+1;
  while(index>from&&ops[index]?.kind==='choice'&&ops[index-1].kind==='choice')index--;
  const frames=[];
  let step;
  do{
   step=gameStep(script,step,step?.next??from);
   frames.push(step);
  }while(!step.error&&!step.choices&&step.op.kind!=='end'&&step.next<=index);
  history=frames.slice(0,Math.max(1,frames.length-before));
  setAuto(false);render(before>0);
 }
 function start(index=0){
  if(compiled!==session.text)compile();
  if(!script||script.errors.length)return;
  setAuto(false);history=[gameStep(script,{},index)];render(true);
 }
 function advance(target){
  if(finish){finish();return}
  const last=history.at(-1);
  if(!last||last.error||last.op.kind==='end'||(last.choices&&!target))return;
  history.push(gameStep(script,last,target?script.scenes.get(target).index:last.next));
  render(true);
 }
 function back(choice){
  const i=choice?history.slice(0,-1).findLastIndex(h=>h.choices):history.length-2;
  if(i<0)return;
  history.length=i+1;setAuto(false);render();
 }
 function measure(){
  if(!active()||!history.length)return;
  const state=history.at(-1);
  if(state.error)return;
  alert(body.scrollHeight>body.clientHeight+2?'表示枠を超えています。スクロールして確認できます。':'');
 }
 function render(play=false){
  stop();alert('');
  body.replaceChildren();$('vnOptions').replaceChildren();
  const h=history.at(-1),op=h?.op;
  const nvl=$('vnStyle').value==='nvl';
  screen.classList.toggle('nvl',nvl);screen.classList.toggle('tall',$('vnSize').value==='tall');
  screen.style.backgroundImage=files.has(h?.bg)?'url("'+files.get(h.bg)+'")':'';
  $('vnActor').hidden=!files.has(h?.char);
  if(!$('vnActor').hidden)$('vnActor').src=files.get(h.char);
  const blocked=!h||!!h.error||!!h.choices||op.kind==='end';
  if(blocked||op.kind==='hold')setAuto(false);
  $('vnAuto').disabled=blocked||op.kind==='hold';
  $('vnNext').disabled=blocked;
  $('vnBack').disabled=history.length<2;
  $('vnRoute').disabled=!history.slice(0,-1).some(x=>x.choices);
  $('vnLocate').disabled=!h;
  $('vnInfo').textContent='';
  $('vnFlags').textContent='';
  if(!h)return;
  if(play&&files.has(h.sound)){
   audio=new Audio(files.get(h.sound));audio.play().catch(()=>{});
  }
  const label={hold:'入力待ち',wait:op.text+'秒待ち',choice:'行動を選択',end:'試遊終了',say:Array.from(op.text).length+'字'};
  $('vnInfo').textContent=(op.scene?op.scene+' ・ ':'')+op.line+'行　'+(label[op.kind]||'');
  $('vnFlags').textContent=h.flags.size?'現在のフラグ　'+[...h.flags].join('、'):'';
  if(h.error)alert(h.error);
  const pages=[];
  for(let node=h.pages;node;node=nvl?node.prev:null)pages.push(node.op);
  let last;
  for(const page of pages.reverse()){
   const p=show(body,'p','');
   if(page.speaker)show(p,'b',page.speaker);
   last=show(p,'span',page.text);
  }
  if(script&&!script.ops.length)show(body,'p','本文を書き始めると、ここで試読できます。');
  for(const c of h.choices||[]){
   const b=show($('vnOptions'),'button',c.text);
   b.onclick=e=>{e.stopPropagation();advance(c.to)};
  }
  function ready(){
   clearInterval(typing);finish=null;
   if(op.kind==='say'&&last)last.textContent=op.text;
   body.scrollTop=body.scrollHeight;measure();
   if(play&&op.kind==='wait')timer=setTimeout(()=>advance(),Number(op.text)*1000);
   else if(auto&&!blocked)timer=setTimeout(()=>advance(),1100+Array.from(op.text).length*60);
  }
  const speed=Number($('vnSpeed').value);
  if(play&&speed&&op.kind==='say'&&last){
   const chars=Array.from(op.text);let i=0;
   finish=ready;last.textContent='';
   typing=setInterval(()=>{
    last.textContent+=chars[i++]||'';body.scrollTop=body.scrollHeight;
    if(i>=chars.length)ready();
   },1000/speed);
  }else ready();
 }
 $('vnMode').onchange=()=>{
  if($('vnMode').value==='game')priorHidden=!!$('consult').hidden;
  saveSettings();layout(false);
 };
 for(const id of ['vnStyle','vnSize','vnSpeed'])$(id).onchange=()=>{saveSettings();render()};
 $('vnScenes').onchange=e=>{
  const scene=script.scenes.get(e.target.value);
  if(scene)start(scene.index);
  e.target.value='';
 };
 $('vnNext').onclick=()=>advance();
 $('vnAuto').onclick=()=>{setAuto(!auto);render(true)};
 $('vnBack').onclick=()=>back(false);
 $('vnRoute').onclick=()=>back(true);
 $('vnLocate').onclick=()=>goTo(history.at(-1)?.op);
 $('vnExpand').onclick=()=>{expand(!expanded);screen.focus();measure()};
 $('vnStart').onclick=()=>start();
 $('vnNear').onclick=()=>seek(3);
 screen.onclick=()=>advance();
 screen.onkeydown=e=>{
  if(e.target!==screen||e.isComposing)return;
  if(['Enter',' '].includes(e.key)){e.preventDefault();advance()}
  if(e.key==='ArrowLeft')back(false);
  if(e.key==='Escape')expand(false);
 };
 field.oncompositionstart=()=>{composing=true};
 field.oncompositionend=()=>{composing=false;edited()};
 $('vnFiles').onchange=e=>{
  for(const file of e.target.files){
   if(!/^(image\/(png|jpeg|webp)|audio\/)/.test(file.type))continue;
   if(files.has(file.name))URL.revokeObjectURL(files.get(file.name));
   files.set(file.name,URL.createObjectURL(file));
  }
  compile();
 };
 $('vnExport').onclick=()=>{
  const link=document.createElement('a');
  link.download=session.id+'.game.md';
  link.href=URL.createObjectURL(new Blob([session.text],{type:'text/markdown;charset=utf-8'}));
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),10000);
 };
 $('vnAsk').onclick=()=>{
  layout(true);
  if(!$('question').value){
   session.question=$('question').value='ゲーム脚本として、プレイヤーの目的、会話のテンポ、選択と結果、再訪時の矛盾を点検してください。イベントID・条件・演出命令を維持し、改善案と理由を示してください。';
  }
  $('question').focus();
 };
 if(typeof ResizeObserver!=='undefined')new ResizeObserver(measure).observe(body);
 return {template,open,close,edited,created,toggleChat,caret(){if(!composing&&active()&&compiled===field.value)seek(0)}};
})();
