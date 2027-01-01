const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const base = __dirname+'/../';
function load(html,model) {
  const elements={};
  class Element{
    constructor(){this.children=[];this.classList={toggle(){},contains(){return false}};this.value='';this.innerHTML='';this.textContent=''}
    setAttribute(k,v){this[k]=v}
    removeAttribute(k){delete this[k]}
    replaceChildren(){this.children=[]}
    append(child){this.children.push(child)}
    scrollIntoView(){}
    focus(){}
  }
  for(const m of html.matchAll(/ id="([\w-]+)"/g))elements[m[1]]=new Element();
  elements.payload.textContent=JSON.stringify(model);
  const document={getElementById:id=>elements[id],documentElement:{dataset:{}},addEventListener(){},querySelectorAll:()=>[],createElement:()=>new Element()};
  const win={document,clearTimeout,setTimeout,clearInterval,setInterval,scrollTo(){},location:{pathname:'/',protocol:'http:',hash:''},matchMedia:()=>({matches:false}),
    fetch:async()=>({ok:true,json:async()=>({events:[],goal:'',revision:0})})};
  win.window=win;
  vm.runInNewContext(html.split('<script>')[1].split('</script>')[0],win);
  function visit(url){win.location.hash=url;win.onhashchange();return elements.view.innerHTML}
  return {elements,visit,win};
}
const html=fs.readFileSync(base+'portal/wiki.html','utf8')
 .replace('__FORMS__',fs.readFileSync(base+'portal/edit.html','utf8'))
 .replace('__FEEDBACK__',fs.readFileSync(base+'portal/feedback.js','utf8'))
 .replace('__STRUCTURE__',fs.readFileSync(base+'portal/structure.js','utf8'))
 .replace('__EDITOR__',fs.readFileSync(base+'portal/editor.js','utf8'))
 .replace('__VN__',fs.readFileSync(base+'portal/vn.js','utf8'))
 .replace('__WRITER__',fs.readFileSync(base+'portal/writer.js','utf8'))
 .replace('__ANALYSIS__',fs.readFileSync(base+'portal/analysis.js','utf8'))
 .replace('__CONSULT__',fs.readFileSync(base+'portal/consult.js','utf8'))
 .replace('__DIRECTIONS__',fs.readFileSync(base+'portal/directions.js','utf8'))
 .replace('__APP__',fs.readFileSync(base+'portal/app.js','utf8'));
const data={entities:[{id:1,name:'澪'},{id:2,name:'港'},{id:3,name:'律'}],relation_types:[{id:1,name:'所属',category:'所属'},{id:2,name:'兄',category:'家族'}],
 relationships:[{source_id:1,target_id:2,type_id:1,subject:'澪',target:'港',predicate:'所属',category:'所属'},
 {subject:'律',target:'澪',predicate:'所属',category:'所属'},
 {subject:'澪',target:'律',predicate:'兄',category:'家族',valid_to:3}],title:'テスト',notes:'',synopsis:'',plans:{},logs:[],drafts:[{id:'a',episode:1,body:'遠い海'}],rows:[
 {subject:'律',kind:'人物',predicate:'概要',value:'兄',version:1,scene:0},
 {subject:'澪',kind:'人物',predicate:'一人称',value:'僕',version:1,scene:0},
 {subject:'澪',kind:'人物',predicate:'所属',value:'港',version:1,target:'港',scene:0},
 {subject:'港',kind:'場所',predicate:'概要',value:'灯台',version:1,scene:0}]};
test('共通メニューと詳細タブ、検索時の画面維持',()=>{
 const {visit,elements:e}=load(html,data);
 assert.match(e.view.innerHTML,/作業の続き/);
 for(const name of ['ホーム','登場人物','世界設定','相関図','プロット','原稿','文体','変更履歴'])assert.ok(e.navigation.innerHTML.includes(name));
 assert.match(visit('#/people'),/<table>/);
 assert.match(visit('#/world'),/灯台/);
 assert.match(visit('#/graph'),/<svg/);
 visit('#/draft/a');assert.equal(e.prose.value,'遠い海');
 for(const tab of ['summary','relations','events','sources','history','voice'])assert.match(visit('#/character/澪/'+tab),/直接編集/);
 const old=e.view.innerHTML;
 assert.match(old,/僕/);
 e.query.value='灯台';e.query.oninput();
 assert.match(e.results.innerHTML,/港/);
 assert.equal(e.view.innerHTML,old);
 assert.match(visit('#/edit/澪'),/直接編集/);
 visit('#/style');assert.equal(e.style.hidden,false);
});
test('プロットの未保存入力を維持',async()=>{
 const {visit,elements:e}=load(html,data);
 visit('#/plot');await new Promise(resolve=>setImmediate(resolve));
 e.goal.value='この話の目的';e.goal.oninput();
 visit('#/people');visit('#/plot');
 assert.equal(e.goal.value,'この話の目的');
});
if(process.argv[2]){
 const page=fs.readFileSync(process.argv[2],'utf8');
 const model=JSON.parse(page.split('id="payload">')[1].split('</script>')[0]);
 const {visit}=load(page,model);
 for(const row of model.rows)visit('#/character/'+encodeURIComponent(row.subject));
 for(const key of ['people','world','draft','graph','history'])visit('#/'+key);
}
test('終了話を含み、期間外の属性参照は相関図に出さない',()=>{
 const {visit,elements:e}=load(html.replace('<body>','<body><input id="graphEpisode">'),data);
 visit('#/graph/澪');
 const change=value=>e.graphEpisode.onchange({target:{value,reportValidity:()=>true}});
 change('3');
 assert.match(e.view.innerHTML,/<svg/);
 change('4');
 assert.doesNotMatch(e.view.innerHTML,/<svg/);
 assert.match(visit('#/entry/港/summary'),/この項目を参照している設定/);
 change('');
 assert.match(visit('#/graph/澪'),/<svg/);
});

test('人物相関図と追加フォームは人物間の関係に限定する',()=>{
 const {visit}=load(html,data);
 for(const url of ['#/graph','#/graph/港','#/character/澪/relations']){
  const view=visit(url);
  assert.match(view,/兄/);
  assert.doesNotMatch(view,/所属|港/);
 }
 assert.match(visit('#/entry/港/relations'),/所属/);
});
test('空の新作はホームから最初の設定を登録できる',()=>{
 const {visit,elements}=load(html,{...data,title:'新作',projectId:'a'.repeat(32),rows:[],entities:[],relationships:[],drafts:[]});
 assert.match(visit('#/home'),/登場人物を追加/);
 visit('#/edit');
 assert.equal(elements.edit.hidden,false);
 assert.equal(elements.worldName.value,'');
 assert.doesNotMatch(visit('#/graph'),/港|澪/);
});
test('あらすじの編集後は冒頭だけで文体を比較できる',async()=>{
 const {visit,elements:e,win}=load(html,data);
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 visit('#/plot');await tick();
 const sent=[];
 win.fetch=async(url,{body})=>{
  sent.push(JSON.parse(body));
  return {ok:true,json:async()=>({choices:[['朝'],['出発','到着','帰還'],['夜']],text:'朝だった。'})};
 };
 e.plotSearch.value='澪';e.plotSearch.oninput();
 const check=e.plotPeople.children[0].children[0];
 check.checked=true;check.onchange();
 assert.equal(e.state.textContent,'未保存');
 e.trialSummary.onclick();await tick();
 assert.deepEqual(sent.at(-1).people,[1]);
 assert.equal(e.trialChoices.children.length,3);
 e.trialChoices.children[1].children[2].onclick();
 assert.equal(e.trialLines.value,'1. 出発\n2. 到着\n3. 帰還');
 e.trialLines.value='・夜明け\n・帰還';
 for(const style of ['一人称','三人称']){
  e.trialStyle.value=style;e.trialOpening.onclick();await tick();
  assert.equal(sent.at(-1).opening,'夜明け');
  assert.equal(sent.at(-1).style,style);
  assert.deepEqual(sent.at(-1).people,[1]);
  assert.ok(!JSON.stringify(sent.at(-1)).includes('帰還'));
 }
 assert.equal(e.trialResults.children.length,2);
});
test('保存中の追加入力を再保存し、チャットの回答で本文を変えない',async()=>{
 const {visit,elements:e,win}=load(html,data);
 visit('#/draft/a');
 const sent=[];
 let finish;
 win.fetch=async(url,{body})=>{
  const item=JSON.parse(body);sent.push(item);
  if(sent.length===1)await new Promise(resolve=>finish=resolve);
  return {ok:true,json:async()=>url.endsWith('chat')?{reply:'相談への回答'}:{...item,episode:1,version:'v'+sent.length}};
 };
 e.prose.value='一行目';e.prose.oninput();
 const saving=e.saveText.onclick();
 e.prose.value='二行目';e.prose.oninput();
 finish();await saving;
 await new Promise(resolve=>setTimeout(resolve,650));
 assert.equal(sent[1].body,'二行目');
 assert.equal(sent[1].version,'v1');
 assert.equal(e.saveState.textContent,'保存済み');
 e.question.value='相談したい';e.question.oninput();await e.sendQuestion.onclick();
 assert.equal(sent[2].body,'二行目');
 assert.equal(e.prose.value,'二行目');
 assert.equal(e.messages.children.at(-1).textContent,'相談への回答');
});
test('推敲対象の引用、差分、置換、挿入、取り消し、古い案の無効化',async()=>{
 const {visit,elements:e,win}=load(html,{...data,drafts:[{id:'a',episode:1,body:'🌙雪の夜。'}]});
 visit('#/draft/a');
 const p=e.prose;
 p.setRangeText=(text,a,b)=>{p.value=p.value.slice(0,a)+text+p.value.slice(b)};
 let request;
 win.fetch=async(url,{body})=>{
  request=JSON.parse(body);
  return {ok:true,json:async()=>url.endsWith('chat')?{reply:'冬の夜'}:{...request,episode:1,version:'v2'}};
 };
 const button=(name,el=e.messages)=>el.textContent===name?el:el.children.map(c=>button(name,c)).find(Boolean);
 const revise=async()=>{
  p.selectionStart=2;p.selectionEnd=5;e.reviseText.onclick();
  assert.equal(e.quoteBody.textContent,'雪の夜');
  await e.sendQuestion.onclick();
  assert.deepEqual(request.selection,{start:1,end:4});
  assert.equal(request.mode,'revise');
 };
 await revise();
 assert.equal(p.value,'🌙雪の夜。');
 assert.ok(button('雪')&&button('冬'));
 button('置き換え').onclick();
 assert.equal(p.value,'🌙冬の夜。');
 button('元に戻す').onclick();
 assert.equal(p.value,'🌙雪の夜。');
 await revise();
 button('直後に挿入').onclick();
 assert.equal(p.value,'🌙雪の夜\n冬の夜。');
 button('元に戻す').onclick();
 await revise();
 const stale=button('置き換え');
 p.value='変更後';p.oninput();stale.onclick();
 assert.equal(p.value,'変更後');
 assert.ok(!button('置き換え'));
 await e.saveText.onclick();
});
test('プロフィールの閲覧と参照登録を区別し、話数で関係を絞る',async()=>{
 const {visit,elements:e,win}=load(html,{...data,drafts:[{id:'d',episode:4,body:'澪'}]});
 visit('#/draft/d');
 e.refDialog.showModal=()=>{};
 e.prose.selectionStart=0;e.prose.selectionEnd=1;
 e.profileText.onclick();
 assert.equal(e.refCard.children[0].textContent,'澪');
 assert.ok(!e.refCard.children.some(x=>x.textContent.includes('兄')));
 assert.ok(!e.refSummary.textContent.includes('澪'));
 const toggle=e.refCard.children[1].children[0];
 toggle.checked=true;toggle.onchange();
 assert.ok(e.refSummary.textContent.includes('澪'));
 let sent;
 win.fetch=async(url,{body})=>{sent=JSON.parse(body);return {ok:true,json:async()=>({reply:'回答'})}};
 e.question.value='相談';e.question.oninput();await e.sendQuestion.onclick();
 assert.deepEqual(sent.references.names,['澪']);
});
test('話し方の直接編集は一人称を先頭に表示し、変更分だけを送る',async()=>{
 const {visit,elements:e,win}=load(html,{...data,editToken:'token'});
 assert.match(visit('#/character/澪/voice'),/直接編集/);
 e.personEditor.showModal=()=>{};
 win.editPerson('澪','voice');
 const first=e.personInputs.children[1].children[0];
 assert.equal(first.children[0].textContent,'一人称');
 assert.equal(first.children[1].value,'僕');
 first.children[1].value='私';
 let request;
 win.fetch=async(url,{body})=>{
  request={url,...JSON.parse(body)};
  return {ok:false,json:async()=>({error:'更新を検出'})};
 };
 await e.personForm.onsubmit({preventDefault(){}});
 assert.deepEqual(request,{url:'/character/save',name:'澪',token:'token',values:{一人称:'私'}});
 assert.equal(e.personMessage.textContent,'更新を検出');
 assert.equal(first.children[1].value,'私');
});
test('人物画像の説明は提案を編集して反映した後にだけ保存する',async()=>{
 const photo='data:image/jpeg;base64,/9j/2Q==';
 const {visit,elements:e,win}=load(html,{...data,portraits:{澪:photo},editToken:'v'});
 assert.match(visit('#/character/澪/summary'),/personPortrait/);
 e.personEditor.showModal=()=>{};
 win.editPerson('澪','summary');
 const calls=[];
 win.fetch=async(url,{body})=>{
  calls.push([url,JSON.parse(body)]);
  return {ok:url.endsWith('describe'),json:async()=>({description:'長い髪',error:'競合'})};
 };
 assert.equal(e.personName.value,'澪');
 await e.describePortrait.onclick();
 assert.deepEqual(calls,[['/character/describe',{portrait:photo}]]);
 assert.equal(e.portraitText.value,'長い髪');
 e.portraitText.value='長い黒髪';e.usePortrait.onclick();
 e.personName.value='美緒';
 await e.personForm.onsubmit({preventDefault(){}});
 assert.deepEqual(calls[1][1],{name:'澪',newName:'美緒',token:'v',values:{外見:'長い黒髪'}});
});
test('原稿レビューは未選択で開始し、選択した候補だけを却下できる',async()=>{
 const {visit,elements:e,win}=load(html,data);
 visit('#/draft/a');
 e.analysisDialog.showModal=()=>{};
 win.confirm=()=>true;
 const report={run:'abc',runs:[{id:'abc',date:'2026-01-02 10:00:00'}],review:['構成'],conflicts:[],changes:
  ['私','僕'].map(value=>({status:'pending',change:{subject:'澪',predicate:'一人称',value},quote:'海',line:1,related:[]}))};
 const sent=[];
 win.fetch=async(url,{body})=>{
  sent.push([url,JSON.parse(body)]);
  return {ok:true,json:async()=>report};
 };
 await e.reviewDraft.onclick();
 assert.equal(e.approveChanges.disabled,true);
 const second=e.analysisBody.children.at(-1).children[0].children[0];
 second.checked=true;second.onchange();
 assert.equal(e.approveChanges.disabled,false);
 await e.rejectChanges.onclick();
 assert.equal(sent[1][0],'/analysis/decide');
 assert.deepEqual(sent[1][1].indices,[1]);
 assert.equal(sent[1][1].decision,'reject');
 assert.equal(e.prose.value,'遠い海');
});
test('作品相談の会話から変更計画を作り、原稿の送信は明示的に選ぶ',async()=>{
 const {visit,elements:e,win}=load(html,data);
 const requests=[];
 const discussion={id:'t',title:'相談',revision:1,turns:[{question:'変えたい',reply:'回答'}],plans:[]};
 win.fetch=async(url,{body})=>{
  requests.push([url,JSON.parse(body)]);
  return {ok:true,json:async()=>url.endsWith('list')?{threads:[]}:url.endsWith('plan')?
    {...discussion,revision:2,plans:[{turn:1,questions:['要確認'],items:[],includeText:true}]}:discussion};
 };
 visit('#/consult');
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(e.consultation.hidden,false);
 e.threadQuestion.value='変えたい';
 await e.sendThread.onclick();
 assert.equal(requests[1][1].includeText,false);
 e.includeDrafts.checked=true;
 await e.makePlan.onclick();
 assert.equal(requests[2][0],'/consult/plan');
 assert.equal(requests[2][1].includeText,true);
 assert.equal(requests[2][1].id,'t');
 assert.equal(e.planVersion.children.length,1);
 assert.equal(e.makePlan.textContent,'計画を再作成');
});
test('変更計画から編集して選んだ候補だけを確認後に反映し、別リクエストで検証',async()=>{
 const {visit,elements:e,win}=load(html,data);
 const calls=[];
 const thread={id:'t',title:'変更',revision:2,turns:[{question:'出身変更',reply:'回答'}],
  plans:[{turn:1,questions:[],items:['出身','一人称'].map(title=>({
   priority:'必須',source:{title,kind:'人物'},before:'港',after:'町',related:[],reason:'確認'}))}]};
 win.fetch=async(url,{body}={})=>{
  if(url==='/')return {ok:false};
  const payload=JSON.parse(body);calls.push([url,payload]);
  if(url==='/consult/apply'){
   thread.plans[0].applied=payload.selection;thread.revision=3;
  }
  if(url==='/consult/verify')thread.plans[0].verification='確認完了';
  return {ok:true,json:async()=>url.endsWith('list')?{threads:[thread]}:thread};
 };
 visit('#/consult');await new Promise(resolve=>setImmediate(resolve));
 const card=e.changePlan.children.find(c=>c.children.some(x=>x.children.some(y=>y.type==='checkbox')));
 const controls=card.children.flatMap(x=>x.children);
 const check=controls.find(x=>x.type==='checkbox'),field=controls.find(x=>x.rows===4);
 field.value='山村';field.oninput();check.checked=true;check.onchange();
 e.applyDialog.showModal=()=>{};e.applyDialog.close=()=>{};e.verifyAfter.checked=true;
 e.showApply.onclick();
 assert.equal(e.applyDiff.children.length,1);
 assert.equal(calls.length,2);
 await e.confirmApply.onclick();
 assert.equal(calls[2][0],'/consult/apply');
 assert.deepEqual(calls[2][1].selection,[{index:0,after:'山村'}]);
 assert.equal(calls[3][0],'/consult/verify');
 assert.equal(calls[3][1].revision,3);
 assert.equal(e.applyTools.hidden,true);
});
test('人物追加では選んだ提案だけを保存し、入力済みの内容を守る',async()=>{
 const {visit,elements:e,win}=load(html,{...data,editToken:'v'});
 assert.match(visit('#/people'),/登場人物を追加/);
 e.personEditor.showModal=()=>{};
 win.editPerson('');
 e.personName.value='灯';
 const summary=e.personInputs.children[1].children[0].children[1];
 let request;
 win.fetch=async(url,{body})=>{
  request={url,...JSON.parse(body)};
  return {ok:url.endsWith('/suggest'),json:async()=>({suggestions:{概要:'提案',基本性格:'慎重',一人称:'僕'},error:'停止'})};
 };
 await e.suggestProfile.onclick();
 assert.equal(request.url,'/character/suggest');
 assert.equal(summary.value,'');
 summary.value='自分の設定';
 e.profileIdeas.children[0].children[2].onclick();
 e.profileIdeas.children[1].children[2].onclick();
 await e.personForm.onsubmit({preventDefault(){}});
 assert.deepEqual(request,{url:'/character/create',name:'灯',token:'v',values:{概要:'自分の設定',基本性格:'慎重'}});
});
test('コンセプトアートを人物別に絞り込み、タグを編集できる', async()=>{
 const art=[{id:'a',title:'二人の旅',tags:[1,3],src:'/art/image/a',revision:1},
            {id:'b',title:'風景',tags:[],src:'/art/image/b',revision:1}];
 const {visit,elements:e,win}=load(html,{...data,art});
 assert.match(visit('#/art'),/風景/);
 assert.doesNotMatch(visit('#/art/1'),/風景/);
 assert.doesNotMatch(visit('#/art/none'),/二人の旅/);
 assert.match(visit('#/character/律/art'),/二人の旅/);
 e.artDialog.showModal=()=>{};
 win.openArt(art[0]);
 assert.equal(e.artTags.children.length,2);
 const check=e.artTags.children[0].children[0];
 assert.equal(check.checked,true);
 check.checked=false;check.onchange();
 let sent;
 win.fetch=async(url,{body})=>{sent=JSON.parse(body);return {ok:false,json:async()=>({error:'停止'})}};
 await e.artForm.onsubmit({preventDefault(){}});
 assert.deepEqual(sent,{id:'a',revision:1,title:'二人の旅',tags:[3]});
});
test('絶対の真実は伏せる設定で追加し、公開可への編集時には版を送る',async()=>{
 const item={id:'abc',revision:2,statement:'鍵は一本',secret:true};
 const {visit,elements:e,win}=load(html,{...data,truths:[item]});
 assert.match(visit('#/truths'),/鍵は一本/);
 e.truthDialog.showModal=()=>{};
 win.editTruth();
 assert.equal(e.truthSecret.value,'yes');
 win.editTruth(item);
 e.truthSecret.value='no';
 let sent;
 win.fetch=async(url,{body})=>{sent={url,...JSON.parse(body)};return {ok:false,json:async()=>({error:'更新済み'})}};
 await e.truthForm.onsubmit({preventDefault(){}});
 assert.deepEqual(sent,{url:'/truths/save',...item,secret:false});
 assert.equal(e.truthError.textContent,'更新済み');
});
test('プロットを開く際に403のHTMLをJSONとして読まない',async()=>{
 const {win,elements:e}=load(html,data);
 win.fetch=async()=>({ok:false,status:403,json:async()=>{throw SyntaxError('invalid')}});
 await win.run('/outline/load',{episode:1},()=>assert.fail());
 assert.match(e.status.textContent,/403.*Cloudflare Access/);
});
test('展開方針の相互リンクと最小入力での追加',async()=>{
 const item={id:'abc',title:'秘密の開示',goal:'二人が和解',kind:'情報開示',status:'進行中',priority:'希望',people:[1],truth:'t'};
 const {visit,win,elements:e}=load(html,{...data,directions:[item],truths:[{id:'t',secret:true,statement:'過去の秘密'}],
  directionOptions:{kind:['その他','情報開示'],status:['未着手','進行中'],priority:['希望']}});
 assert.match(visit('#/directions'),/秘密の開示/);
 assert.match(visit('#/directions/abc'),/二人が和解/);
 assert.match(visit('#/character/澪/summary'),/秘密の開示/);
 assert.match(visit('#/truths'),/秘密の開示/);
 e.directionDialog.showModal=()=>{};
 win.editDirection();
 e.dirTitle.value='別の方針';e.dirGoal.value='協力する';
 let sent;
 win.fetch=async(url,{body})=>{sent=JSON.parse(body);return {ok:false,json:async()=>({error:'停止'})}};
 await e.directionForm.onsubmit({preventDefault(){}});
 assert.equal(sent.status,'未着手');
 assert.equal(sent.goal,'協力する');
 assert.deepEqual(sent.people,[]);
 assert.equal(sent.truth,null);
});
test('プロットで執筆をCLIに切り替え、原稿でも選択を維持する',async()=>{
 const {visit,elements:e,win}=load(html,{...data,writer:'gemma',writerModel:'Gemma',cliModel:'test'});
 visit('#/plot');await new Promise(resolve=>setImmediate(resolve));
 assert.equal(e.writerChoice.value,'gemma');
 e.writerChoice.value='codex';e.writerChoice.onchange();
 visit('#/draft');
 assert.equal(e.writerChoice.value,'codex');
 assert.equal(e.writerNotice.hidden,true);
 const sent=[];
 win.fetch=async(url,opts)=>{sent.push(opts.headers['X-Writer']);return {ok:true,json:async()=>({})}};
 await win.portalRequest('/outline/write');
 e.writerChoice.value='gemma';e.writerChoice.onchange();
 await win.portalRequest('/outline/write');
 assert.deepEqual(sent,['codex','gemma']);
});
test('試作の左右スワイプ、縦スクロール、取り消しと提案の確認',async()=>{
 const {visit,elements:e,win}=load(html,data);
 const votes=[];
 win.fetch=async(url,{body})=>{
  if(url==='/feedback/vote')votes.push(JSON.parse(body).vote);
  return {ok:true,json:async()=>url==='/feedback/load'?{cards:['朝','昼'].map((text,i)=>({text,key:i,draft:'a',number:i+1,episode:1,vote:0,note:''})),body:'',revision:0}:{body:'説明を抑える'}};
 };
 visit('#/feedback');await new Promise(resolve=>setImmediate(resolve));
 const area=e.samplePassage;
 const swipe=(x,y)=>{
  area.onpointerdown({pointerId:1,isPrimary:true,button:0,currentTarget:{setPointerCapture(){}},clientX:0,clientY:0});
  return area.onpointerup({pointerId:1,clientX:x,clientY:y});
 };
 assert.equal(area.textContent,'朝');
 e.voteSkip.onclick();
 assert.equal(area.textContent,'昼');
 e.voteSkip.onclick();
 assert.equal(area.textContent,'朝');
 assert.deepEqual(votes,[]);
 await swipe(70,150);await swipe(90,0);
 assert.equal(area.textContent,'昼');
 e.voteSkip.onclick();
 assert.equal(e.sampleArea.hidden,true);
 e.resumeSample.onclick();
 assert.equal(area.textContent,'昼');
 await swipe(-80,10);await e.undoVote.onclick();
 assert.deepEqual(votes,[1,-1,0]);
 assert.equal(area.textContent,'昼');
 await e.suggestMaster.onclick();
 assert.equal(e.masterBody.value,'説明を抑える');
 assert.match(e.masterState.textContent,/未適用/);
});
test('共通テーマで試作を作り、生成した一組だけ評価する',async()=>{
 const {visit,elements:e,win}=load(html,data);
 const batch={id:'abc123',theme:'再会',target:2,done:2,writer:'codex',length:600};
 let sent;
 win.confirm=()=>true;
 win.fetch=async(url,{body})=>{
  if(url==='/trials/start')sent=JSON.parse(body);
  const cards=[{draft:'a',text:'既存の原稿',vote:0},{batch:batch.id,draft:'b',title:'再会 ・ 試作 1',text:'駅に着いた。',vote:0}];
  return {ok:true,json:async()=>url==='/feedback/load'?{cards,body:'',revision:0}:{batch:sent?batch:null,running:false}};
 };
 visit('#/feedback');await new Promise(resolve=>setImmediate(resolve));
 e.batchTheme.value='再会';e.batchCount.value='2';e.batchLength.value='600';
 await e.batchStart.onclick();
 assert.equal(sent.target,2);
 assert.equal(sent.theme,'再会');
 assert.equal(e.batchRead.hidden,false);
 await e.batchRead.onclick();
 assert.equal(e.samplePassage.textContent,'駅に着いた。');
 assert.equal(e.sampleDraft.value,batch.id);
});
test('15ビートの話数割当、提案の採用、保存後の各話への連携',async()=>{
 const structure={revision:0,total:10,core:['','','',''],beats:Array.from({length:15},()=>({start:0,end:0,text:''}))};
 const beatInfo=structure.beats.map((_,i)=>['構成'+i,i===0?'0〜1%':'50%','問い']);
 const {visit,elements:e,win}=load(html,{...data,structure,beatInfo,coreLabels:['望み','恐れ','主題','見どころ']});
 visit('#/plot');await new Promise(resolve=>setImmediate(resolve));
 assert.equal(e.sheetPage.hidden,false);
 assert.equal(e.beatTrack.children.length,15);
 e.beatStart.value='1';e.beatStart.oninput();
 e.beatText.value='冒頭の場面';e.beatText.oninput();
 e.mapBeats.onclick();
 assert.equal(e.beatStart.value,1);
 e.beatNext.onclick();assert.equal(e.beatStart.value,5);
 let saved;
 win.fetch=async(url,{body})=>{
  if(url==='/structure/save')saved=JSON.parse(body);
  return {ok:true,json:async()=>url==='/structure/save'?{...saved,revision:1}:{items:[{id:2,text:'主題の場面'}]}};
 };
 await e.beatSuggest.onclick();
 assert.equal(e.beatText.value,'');
 e.sheetResults.children.at(-1).onclick();
 assert.equal(e.beatText.value,'主題の場面');
 await e.saveSheet.onclick();
 assert.equal(saved.beats[0].text,'冒頭の場面');
 e.episodeTab.onclick();
 assert.equal(e.activeBeats.children.length,1);
 assert.equal(e.activeBeats.children[0].children[1].textContent,'冒頭の場面');
 e.trialTab.onclick();
 assert.equal(e.trial.hidden,false);
 assert.equal(e.episodeEvents.hidden,true);
});
test('EPUBの収録順を編集し、生成順へ戻しても収録対象を保持する',async()=>{
 const {elements:e,win}=load(html,data);
 e.epubDialog.showModal=()=>{};
 win.fetch=async()=>({ok:true,json:async()=>({items:[{id:'a',title:'先'},{id:'b',title:'後'}]})});
 await win.openEpub();
 const first=e.epubItems.children[0];
 const check=first.children[0].children[0];
 check.checked=false;check.onchange();
 first.children[2].onclick();
 assert.equal(e.epubItems.children[0].children[0].children[1].textContent,'後');
 e.epubReset.onclick();
 assert.equal(e.epubItems.children[0].children[0].children[1].textContent,'先');
 assert.equal(e.epubItems.children[0].children[0].children[0].checked,false);
 e.epubNone.onclick();assert.equal(e.epubDownload.disabled,true);
 e.epubAll.onclick();assert.equal(e.epubCount.textContent,'2 / 2件を収録');
});
test('一冊生成で構成を作成し、最終話の保存後にEPUB出力を表示',async()=>{
 const {elements:e,win}=load(html,data);
 e.serialDialog.showModal=()=>{};
 const requests=[];
 win.fetch=async(url,opts)=>{
  requests.push([url,JSON.parse(opts.body).done]);
  const n=requests.length;
  return {ok:true,json:async()=>({total:n===1?0:2,done:Math.max(0,n-2),size:3000,theme:'星'})};
 };
 await win.openSerial();
 await e.serialStart.onclick();
 assert.deepEqual(requests,[['/serial/status',undefined],['/serial/step',0],['/serial/step',0],['/serial/step',1]]);
 assert.equal(e.serialBook.hidden,false);
 assert.equal(e.serialStart.disabled,true);
});
test('ゲームシナリオの試遊、分岐、巻き戻し、相談、通常モードへの復帰',()=>{
 const body='## a\n人「開ける？」\n▶ はい → b\n▶ いいえ → c\n## b\n@set 開扉\n扉が開く\n@end\n## c\n戻る\n@end';
 const {visit,elements:e}=load(html,{...data,drafts:[{id:'a',episode:1,body}]});
 e.vnScreen.style={};
 visit('#/draft/a');
 e.vnMode.value='game';e.vnMode.onchange();
 assert.equal(e.vn.hidden,false);
 e.vnStart.onclick();e.vnNext.onclick();
 assert.equal(e.vnOptions.children.length,2);
 e.vnOptions.children[0].onclick({stopPropagation(){}});
 assert.match(e.vnFlags.textContent,/開扉/);
 e.vnRoute.onclick();assert.equal(e.vnFlags.textContent,'');
 e.vnOptions.children[1].onclick({stopPropagation(){}});
 assert.equal(e.vnText.children[0].children[0].textContent,'戻る');
 e.toggleConsult.onclick();assert.equal(e.consult.hidden,false);
 e.toggleConsult.onclick();assert.equal(e.vn.hidden,false);
 e.vnMode.value='novel';e.vnMode.onchange();
 assert.equal(e.vn.hidden,true);assert.equal(e.prose.value,body);
});
test('外部で作った脚本は冒頭の明示指定で試遊を開き、手動設定を優先する',()=>{
 const body='# 夏\r\n【ゲームシナリオ】\r\n## start\n夏\n@end';
 const {visit,elements:e,win}=load(html,{...data,drafts:[{id:'a',episode:1,body},{id:'b',episode:2,body:'小説\n【ゲームシナリオ】'}]});
 const prefs=new Map();
 win.localStorage={getItem:k=>prefs.get(k),setItem:(k,v)=>prefs.set(k,v)};
 e.vnScreen.style={};
 visit('#/draft/a');
 assert.equal(e.vnMode.value,'game');
 assert.equal(e.vn.hidden,false);
 e.vnMode.value='novel';e.vnMode.onchange();
 visit('#/draft/b');
 assert.equal(e.vnMode.value,'novel');
 visit('#/draft/a');
 assert.equal(e.vnMode.value,'novel');
});
test('新規ゲームのひな型から依頼を受けて報告する',()=>{
 const {visit,elements:e,win}=load(html,data);
 visit('#/draft');
 e.vnNew.value='game';e.vnNew.onchange();
 e.vnTemplate.value='quest';
 const body=vm.runInNewContext('vn.template()',win);
 assert.match(body,/@set 受注/);
 const t=load(html,{...data,drafts:[{id:'a',episode:1,body}]});
 t.elements.vnScreen.style={};
 t.visit('#/draft/a');
 const ui=t.elements;
 ui.vnMode.value='game';ui.vnMode.onchange();
 ui.vnStart.onclick();
 for(const expected of ['配達を引き受ける','港へ届ける','報酬を受け取る']){
  const b=ui.vnOptions.children[0];
  assert.equal(b.textContent,expected);
  b.onclick({stopPropagation(){}});
  ui.vnNext.onclick();
 }
 assert.equal(ui.vnOptions.children.length,1);
 assert.match(ui.vnFlags.textContent,/完了/);
});
