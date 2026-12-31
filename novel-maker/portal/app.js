const online=location.protocol!=='file:';
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const path=(...args)=>'#/'+args.map(encodeURIComponent).join('/');
const link=(url,label,cls='')=>'<a class="'+cls+'" href="'+esc(url)+'">'+esc(label)+'</a>';
const listItem=(url,label,note='')=>'<a class="list-item" href="'+esc(url)+'">'+esc(label)+'<small>'+esc(note)+'</small></a>';
const empty=(msg='未登録')=>'<p class="empty">'+esc(msg)+'</p>';
const box=(heading,html)=>'<section class="box"><h2>'+esc(heading)+'</h2>'+html+'</section>';
const title=(label,tools='')=>'<div class="section-title"><h1>'+esc(label)+'</h1>'+tools+'</div>';
const grid=(main,side)=>'<div class="grid"><div class="stack">'+main+'</div><aside class="stack">'+side+'</aside></div>';
const date=d=>d?new Date(d).toLocaleDateString('ja-JP',{year:'numeric',month:'2-digit',day:'2-digit'}):'未登録';
const unique=items=>[...new Set(items)];
const paths={
 feedback:'M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z',
 directions:'M5 21V3m0 1h13l-3 4 3 4H5',
 truths:'M12 2 3 6v5c0 5 4 9 9 11 5-2 9-6 9-11V6Z M8 12l3 3 5-6',
 art:'M3 4h18v16H3zM3 17l6-6 4 4 3-3 5 5M16 8a1 1 0 1 0 0 .1',
 consult:'M4 3h16v14H9l-5 4V3ZM8 8h8M8 12h5',
 home:'M3 10 12 3 21 10V21H15V14H9V21H3Z',
 people:'M16 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M17 4a4 4 0 0 1 0 7m1 4q4 1 4 6',
 world:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M2 12H22M12 2Q3 12 12 22Q21 12 12 2',
 graph:'M9 2h6v6H9zM2 16h6v6H2zM16 16h6v6h-6zM12 8v4M5 16v-4h14v4',
 plot:'M9 5h12M9 12h12M9 19h12M3 5h1M3 12h1M3 19h1',
 draft:'M5 2h9l5 5v15H5zM14 2v6h5M9 12h6M9 16h6',
 style:'M3 6V3h18v3M12 3v18M8 21h8',
 history:'M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v6l4 2',
 search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6',
 menu:'M3 5h18M3 12h18M3 19h18',
 settings:'M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7zM13 15h4v4h-4z',
 book:'M12 6Q8 3 2 4v15q6-1 10 2 4-3 10-2V4q-6-1-10 2v15'
};
const icon=id=>'<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[id]+'"/></svg>';
const menus={home:'ホーム',people:'登場人物',world:'世界設定',truths:'絶対の真実',art:'コンセプトアート',graph:'相関図',consult:'作品相談',directions:'展開方針',plot:'プロット',draft:'原稿',feedback:'評価・フィードバック',style:'文体',history:'変更履歴'};
const tabs={summary:'概要',voice:'話し方',relations:'人物関係',events:'作中の出来事',sources:'出典',history:'変更履歴'};
const rename={'基本性格':'性格','小ネタ':'補足情報','作中の動向':'作中の出来事','作中の記録':'関連する記述','過去の記録':'変更履歴','未確認':'未登録'};
const label=k=>Object.hasOwn(rename,k)?rename[k]:k;
const key='novel:'+(model.projectId||model.title)+':';
const get=(k,d)=>{try{return JSON.parse(localStorage.getItem(key+k))??d}catch{return d}};
const put=(k,v)=>{try{localStorage.setItem(key+k,JSON.stringify(v))}catch{}};
let rows,records,people,world,searchIndex,section,editName,cardMode=false;
const facts=n=>records.get(n)||[];
const person=n=>facts(n)[0]?.kind==='人物';
const route=(n,t='summary')=>path(person(n)?'character':'entry',n,t);
const attr=(n,...keys)=>keys.map(k=>facts(n).find(r=>r.predicate===k)?.value).find(Boolean)||'未登録';
const legacy=r=>r.status?.startsWith('旧稿・');
const draftTitle=d=>d.episode?('第'+d.episode+'話　'+(d.body.match(/^#+[ \t]+(.+)/)?.[1].replace(/^第\d+話\s*/,'')||d.id)):'シーン '+d.scene;
const updated=n=>model.logs.find(l=>l.after.subject===n)?.date;
const showTime=r=>r.episode||('シーン '+r.scene);
function indexData(){
 rows=model.rows.filter(r=>r.version===1&&($('legacy').checked||!legacy(r)));
 records=new Map();
 for(const r of rows){
  if(!records.has(r.subject))records.set(r.subject,[]);
  records.get(r.subject).push(r);
 }
 const names=[...records.keys()].sort((a,b)=>a.localeCompare(b,'ja'));
 people=names.filter(person);world=names.filter(n=>!person(n));
 searchIndex=[
  ...(model.directions||[]).map(d=>[d.title,'展開方針',path('directions',d.id),d.goal+' '+d.kind]),
  ...(model.truths||[]).map((t,i)=>['真実 '+(i+1)+'　'+t.statement.slice(0,36),'絶対の真実',path('truths',t.id),t.statement]),
  ...names.map(n=>[n,facts(n)[0].kind,route(n),facts(n).map(r=>label(r.predicate)+' '+r.value).join('　')]),
  ...model.drafts.map(d=>[draftTitle(d),'原稿',path('draft',d.id),d.body]),
  ...Object.entries(model.plans).map(([i,p])=>['第'+i+'話','プロット',path('plot',i),p.goal+' '+p.events.map(e=>Object.values(e).join(' ')).join(' ')]),
  ...Object.entries(menus).map(([k,v])=>[v,'メニュー',path(k),''])
 ];
}
function nav(){
 $('navigation').innerHTML=Object.entries(menus).map(([id,name])=>
  ({home:'<small>作品</small>',consult:'<small>制作</small>',history:'<small>管理</small>'}[id]||'')+
  '<a href="'+path(id)+'" '+(id===section?'aria-current="page"':'')+'>'+icon(id)+name+
  (id==='people'||id==='world'?'<span>'+(id==='people'?people:world).length+'</span>':'')+'</a>').join('');
}
function historyList(name,limit){
 const logs=model.logs.filter(l=>!name||l.after.subject===name);
 const changes=logs.slice(0,limit).map(l=>{
  const a=l.after;
  return '<div class="log"><div class="row">'+link(route(a.subject),a.subject)+'<time>'+date(l.date)+'</time></div><b>'+esc(label(a.predicate))+'</b>'+
  (l.before?'<p class="old">変更前　'+esc(value(l.before))+'</p>':'')+'<p class="new">'+(l.before?'変更後':'追加')+'　'+esc(value(a))+'</p></div>';
 });
 if(!limit){
  for(const r of model.rows.filter(r=>r.version>1&&(!name||r.subject===name)&&($('legacy').checked||!legacy(r)))){
   changes.push('<div class="log">'+link(route(r.subject),r.subject)+'　'+esc(label(r.predicate))+'　<small>'+esc(showTime(r))+'</small><p>'+esc(r.value)+'</p></div>');
  }
 }
 return changes.join('')||empty('変更はありません');
}
function home(){
 const latest=new Map();
 for(const d of model.drafts)if(d.episode&&!latest.has(d.episode))latest.set(d.episode,d);
 const lengths=ds=>ds.reduce((sum,d)=>sum+d.body.replace(/^#+.*$/gm,'').replace(/\s/g,'').length,0);
 const scenes=model.drafts.filter(d=>d.scene);
 const num=episode||get('episode',0)||Math.max(1,...Object.keys(model.plans),...latest.keys());
 const plan=model.plans[num], current=latest.get(num);
 const history=get('recent',[]).filter(r=>!r.name||records.has(r.name));
 const stats={'登場人物':people.length+'人','世界設定':world.length+'件','文字数':(lengths([...latest.values()])+lengths(scenes)).toLocaleString(),'話数':latest.size+'話'};
 const summary='<section class="box"><div class="pad"><div class="row"><h2>あらすじ</h2>'+(online?'<button class="ghost" id="changeIntro">編集</button>':'')+'</div><p class="description" id="intro">'+esc(model.synopsis||'あらすじは未登録です。')+'</p></div>'+
 '<dl class="stats">'+Object.entries(stats).map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+v+'</dd></div>').join('')+'</dl><div class="hint">文字数は各話の最新稿と登録済みシーンの合計です。見出し・空白を除きます。</div></section>';
 const progress='<section class="box"><div class="row"><h2>作業の続き　 第'+num+'話</h2>'+link(path('plot',num),'プロットを開く','btn')+'</div>'+
 (plan?'<div class="pad"><b>'+esc(plan.goal||'目的は未登録')+'</b><ol>'+plan.events.map(e=>'<li>'+esc(e.title)+'</li>').join('')+'</ol></div>':empty('この話のプロットはまだありません。'))+
 (current?listItem(path('draft',current.id),'最新稿を読む　'+current.id,date(current.date)):'')+'</section>';
 return title(model.title,online&&!records.size? '<button id="addPerson">＋ 登場人物を追加</button>' :'')+grid(summary+progress+box('最近変更された設定',historyList(null,3)),
 box('最近閲覧したページ',history.slice(0,6).map(r=>listItem(r.url,r.title,r.section)).join('')||empty('閲覧したページがここに表示されます。'))+
 box('制作メニュー',listItem(path('people'),'登場人物を確認',people.length+'人')+listItem(path('draft'),'原稿を開く',latest.size+'話 ・ '+model.drafts.length+'稿')+listItem(path('style'),'文体を設定')));
}
function library(isPerson){
 const names=isPerson?people:world;
 const info=n=>isPerson?[n,attr(n,'所属','所属勢力','所属組織','通学先'),attr(n,'身分','役職','階級','立場','役目'),attr(n,'一人称'),attr(n,'初登場'),date(updated(n))]:
 [n,facts(n)[0].kind,attr(n,'概要','説明')==='未登録'?facts(n)[0].value:attr(n,'概要'),date(updated(n))];
 const columns=isPerson?['名前','所属','身分・役職','一人称','初登場','最終更新']:['名前','分類','概要','最終更新'];
 const tools='<div class="bar"><button class="secondary" id="mode">'+(cardMode?'表で表示':'カードで表示')+'</button>'+(online?isPerson?'<button id="addPerson">＋ 登場人物を追加</button>':link(path('edit'),'＋ 設定を追加','btn'):'')+'</div>';
 return title((isPerson?'登場人物':'世界設定')+'　'+names.length,tools)+(!names.length?empty():
 cardMode?'<div class="cards">'+names.map(n=>'<a href="'+route(n)+'" class="box pad"><h3>'+esc(n)+'</h3><span class="muted">'+esc(info(n).slice(1,4).join(' ・ '))+'</span></a>').join('')+'</div>':
 '<div class="box scroll"><table><thead><tr>'+columns.map(c=>'<th>'+c+'</th>').join('')+'</tr></thead><tbody>'+names.map(n=>'<tr>'+info(n).map((s,i)=>'<td>'+(i?'<span class="truncate" title="'+esc(s)+'">'+esc(s)+'</span>':link(route(n),s))+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>');
}
function fields(items){
 return items.length?'<dl class="fields">'+items.map(r=>'<div><dt>'+esc(label(r.predicate))+'</dt><dd>'+esc(r.value)+
 (legacy(r)?' <span class="pill">旧稿</span>':'')+(r.target&&records.has(r.target)?'<br>'+link(route(r.target),r.target+' ↗'):'')+'</dd></div>').join('')+'</dl>':empty();
}
let graphEpisode=null;
const personal=r=>['家族','友好','師弟','感情','敵対','主従'].includes(r.category);
const connections=n=>model.relationships.filter(r=>records.has(r.subject)&&records.has(r.target)
 &&(!person(n)||(person(r.subject)&&person(r.target)&&personal(r)))
 &&(r.subject===n||r.target===n)&&(!graphEpisode||((!r.valid_from||r.valid_from<=graphEpisode)
 &&(!r.valid_to||graphEpisode<=r.valid_to))));
const neighbor=(n,r)=>r.subject===n?r.target:r.subject;
function relationForm(n,r){
 if(!online)return '';
 const source=model.entities.find(x=>x.name===n);
 const options=items=>items.map(x=>'<option value="'+x.id+'">'+esc(x.name)+'</option>').join('');
 const fields=r?'':'<label>相手<select required name="target_id">'+options(model.entities.filter(x=>x!==source&&records.has(x.name)&&(!person(n)||person(x.name))))+'</select></label>'+
  '<label>関係<select required name="type_id">'+options(person(n)?model.relation_types.filter(personal):model.relation_types)+'</select></label>';
 return '<details><summary>'+(r?'期間・説明を編集':'関係を追加')+'</summary><form class="relation-form" data-source="'+source.id+'" data-target="'+(r?.target_id||'')+'" data-type="'+(r?.type_id||'')+'" data-id="'+(r?.id||'')+'">'+
 fields+'<label>開始話<input name="valid_from" type="number" min="1" placeholder="指定なし" value="'+(r?.valid_from||'')+'"></label>'+
 '<label>終了話（含む）<input name="valid_to" type="number" min="1" placeholder="指定なし" value="'+(r?.valid_to||'')+'"></label>'+
 '<label>説明<textarea name="description" maxlength="2000">'+esc(r?.description)+'</textarea></label>'+
 '<button type="submit">保存</button></form></details>';
}
function bindGraph(){
 if(!$('graphEpisode'))return;
 $('graphEpisode').onchange=e=>{
  if(e.target.reportValidity()){graphEpisode=Number(e.target.value)||null;render()}
 };
 for(const f of document.querySelectorAll('.relation-form'))f.onsubmit=e=>{
  e.preventDefault();
  const v=new FormData(f),d=f.dataset;
  run('/relations',{relation_id:Number(d.id)||null,source_id:Number(d.source),
    target_id:Number(d.target||v.get('target_id')),type_id:Number(d.type||v.get('type_id')),
    valid_from:Number(v.get('valid_from'))||null,valid_to:Number(v.get('valid_to'))||null,
    description:v.get('description')},()=>{editName=null;refreshData()});
 };
}
function graph(n){
 const tools='<label class="pad">表示する話数 <input id="graphEpisode" type="number" min="1" placeholder="全期間" value="'+(graphEpisode||'')+'"></label>'+relationForm(n);
 return tools+network(n);
}
function network(n){
 const rel=connections(n), peers=unique(rel.map(r=>neighbor(n,r)));
 if(!peers.length)return empty('関係は未登録です。');
 const h=Math.max(232,Math.ceil(peers.length/2)*94), y=h/2;
 const short=s=>s.length>11?s.slice(0,10)+'…':s;
 let edges='',nodes='';
 peers.forEach((x,i)=>{
  const right=i%2===1, amount=Math.ceil((peers.length-(i%2))/2);
  const px=right?535:85,py=h*(Math.floor(i/2)+.5)/amount;
  const pair=rel.filter(t=>neighbor(n,t)===x);
  const captions=unique(pair.map(t=>((t.subject===n)===right?'→ ':'← ')+label(t.predicate)));
  const caption=captions.join(' ').length<=11?captions.join(' '):captions[0]+' ほか'+(captions.length-1)+'件';
  edges+='<path d="M310 '+y+' L'+px+' '+py+'" stroke="var(--sub)" fill="none"/>';
  nodes+='<text class="caption" x="'+(right?431:189)+'" y="'+((py+y)/2-7)+'">'+esc(short(caption))+'</text>'+
  '<a href="'+route(x)+'"><title>'+esc(x)+'</title><rect x="'+(px-81)+'" y="'+(py-21)+'" width="162" height="42" rx="6"/><text x="'+px+'" y="'+(py+5)+'">'+esc(short(x))+'</text></a>';
 });
 return '<div class="graph"><svg role="group" aria-label="相関図" viewBox="0 0 620 '+h+'" text-anchor="middle">'+edges+nodes+
 '<rect class="center" x="229" y="'+(y-22)+'" width="162" height="44" rx="6"/><text x="310" y="'+(y+5)+'">'+esc(short(n))+'</text></svg></div>'+
 peers.map(x=>'<details><summary>'+esc(x)+'</summary>'+rel.filter(r=>neighbor(n,r)===x).map(r=>'<p>'+link(route(r.subject),r.subject)+' → '+link(route(r.target),r.target)+'　'+esc(label(r.predicate))+'</p><p>'+esc(r.description)+'</p><small>'+esc(r.category)+' ・ '+(r.valid_from||'開始未指定')+' 〜 '+(r.valid_to||'終了未指定')+'</small>'+(r.subject===n?relationForm(n,r):link(person(n)?path('graph',r.subject):route(r.subject),'相手を表示'))).join('')+'</details>').join('');
}
function graphPage(name){
 const names=[...people];
 const focus=names.includes(name)?name:names.sort((a,b)=>connections(b).length-connections(a).length)[0];
 if(!focus)return title('相関図')+empty('関係が登録されていません。');
 return title('相関図','<label>中心に表示　<select id="focus">'+names.map(x=>'<option '+(x===focus?'selected':'')+'>'+esc(x)+'</option>').join('')+'</select></label>')+
 grid(box(focus,graph(focus)),box('関係人物',listItem(route(focus),focus,'詳細を開く')+unique(connections(focus).map(r=>neighbor(focus,r))).map(x=>listItem(path('graph',x),x,'中心に表示')).join('')));
}
function detail(n,tab){
 const own=facts(n), isPerson=person(n),rel=connections(n);
 const sections={...tabs};
 if(isPerson)sections.art='コンセプトアート';
 if(!isPerson){delete sections.voice;sections.relations='関連項目'}
 if(!Object.hasOwn(sections,tab))tab='summary';
 const navTabs='<div class="tabs">'+Object.entries(sections).map(([id,t])=>'<a href="'+route(n,id)+'" '+(tab===id?'aria-current="page"':'')+'>'+t+'</a>').join('')+'</div>';
 const source=own.filter(r=>r.excerpt).sort((a,b)=>parseInt(a.lines)-parseInt(b.lines));
 const voice=['一人称','二人称','口調','台詞例'];
 const speech=r=>/一人称|二人称|口調|話し方|台詞|セリフ|語尾|敬語|呼び方/.test(r.predicate);
 const event=r=>r.scene>0||/事件|失踪|転機|出会い|初登場|出来事|経歴|任務|行動/.test(r.predicate);
 const primary=['概要','基本性格','性格','外見','容姿','価値観','立場','身分','所属','役職'];
 let body='';
 if(tab==='summary'){
  const top=own.filter(r=>primary.includes(r.predicate)).sort((a,b)=>primary.indexOf(a.predicate)-primary.indexOf(b.predicate));
  const rest=own.filter(r=>!top.includes(r)&&(!isPerson||!speech(r)));
  body=(top.length?box('基本情報',fields(top)):'')+(rest.length?box(top.length?'補足情報':'基本情報',fields(rest)):'')||empty();
 }
 if(tab==='art')body=artGallery(String(model.entities.find(e=>e.name===n)?.id),true);
 if(tab==='voice')body=box('話し方',fields(voice.map(predicate=>own.find(r=>r.predicate===predicate)||{predicate,value:'未登録'}).concat(own.filter(r=>speech(r)&&!voice.includes(r.predicate)))));
 if(tab==='relations')body=box(sections[tab],graph(n));
 if(tab==='events')body=box('作中の出来事',own.filter(event).sort((a,b)=>a.scene-b.scene||parseInt(a.lines)-parseInt(b.lines)).map(r=>'<div class="list-item"><small>'+esc(showTime(r))+'</small><b>'+esc(label(r.predicate))+'</b>　'+esc(r.value)+'</div>').join('')||empty());
 if(tab==='sources')body=box('関連する記述',source.map(r=>'<details><summary>'+esc(label(r.predicate))+' ・ '+esc(showTime(r))+'　'+esc(r.lines)+'行</summary><blockquote>'+esc(r.excerpt)+'</blockquote></details>').join('')||empty());
 if(tab==='history')body=box('変更履歴',historyList(n));
 const incoming=unique(rows.filter(r=>r.target===n).map(r=>r.subject));
 const portrait=isPerson&&Object.hasOwn(model.portraits||{},n)?'<img class="personPortrait box" alt="'+esc(n)+'" src="'+esc(model.portraits[n])+'">':'';
 const side=portrait+(isPerson?relatedDirections(d=>d.people.includes(model.entities.find(e=>e.name===n)?.id)):'')+box('関連情報',listItem(route(n,'sources'),'出典',source.length+'件')+listItem(route(n,'history'),'最終更新',date(updated(n)))+(isPerson&&rel.length?listItem(path('graph',n),'相関図を開く','この項目を中心に表示'):''));
 return '<div class="crumb">'+link(path(section),menus[section])+' / '+esc(own[0].kind)+'</div>'+
 title(n,online?(isPerson?'<button id="editPerson">直接編集</button>':link(path('edit',n),'設定編集','btn')):'')+navTabs+
 grid(body,side+(incoming.length?box('この項目を参照している設定',incoming.map(x=>listItem(route(x),x)).join('')):''));
}
function draftPage(id){
 const d=model.drafts.find(x=>x.id===id);
 if(online&&d?.episode)return '';
 if(online&&!d)return title('原稿','<div class="bar"><button id="openSerial">一冊を生成</button><button id="openEpub" class="secondary">EPUB出力</button><button id="openTrash" class="secondary">ごみ箱</button><button id="startDraft">＋ 新しい原稿</button></div>')+box('原稿一覧',draftLinks());
 return title('原稿','<span class="pill">閲覧のみ</span>')+
 (d?grid('<section class="box"><h2>'+esc(draftTitle(d))+'</h2><div class="reader '+($('serif').checked?'serif':'')+'">'+esc(d.body)+'</div></section>',box('原稿一覧',draftLinks())):box('原稿一覧',draftLinks()));
}
function draftLinks(){
 return model.drafts.map(d=>{
  const item=listItem(path('draft',d.id),draftTitle(d),(d.date?date(d.date)+'　':'')+d.body.replace(/^#+.*$/gm,'').replace(/\s/g,'').length+'文字');
  if(!online||!d.episode)return item;
  return '<div class="draftRow">'+item+'<button class="ghost trashAction" data-remove-draft="'+esc(d.id)+'" aria-label="'+esc(draftTitle(d))+'を削除">削除</button></div>';
 }).join('')||empty('まだ原稿がありません。');
}
function closeSearch(){
 $('results').hidden=true;$('query').setAttribute('aria-expanded','false');
 $('query').removeAttribute('aria-activedescendant');
}
let cursor=-1;
function search(){
 const term=$('query').value.trim().toLowerCase();
 if(!term)return closeSearch();
 const hits=searchIndex.filter(([name,type,url,content])=>(name+' '+content).toLowerCase().includes(term))
 .sort((a,b)=>Number(b[0].toLowerCase().includes(term))-Number(a[0].toLowerCase().includes(term)));
 cursor=-1;
 $('results').innerHTML=hits.map(([name,type,url,content],i)=>{
  const pos=content.toLowerCase().indexOf(term);
  return '<a role="option" id="hit'+i+'" href="'+esc(url)+'">'+esc(name)+'<small>'+esc(type+'　'+content.slice(Math.max(0,pos-14),pos+64))+'</small></a>';
 }).join('')||empty('該当する項目はありません。');
 $('results').hidden=false;$('query').setAttribute('aria-expanded','true');
}
$('query').oninput=search;$('query').onfocus=search;
$('results').onclick=()=>{$('query').value='';closeSearch()};
document.addEventListener('click',e=>{if(!e.target.closest('#searchBox'))closeSearch()});
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'){closeSearch();toggleMenu(false)}
 if(e.key==='/'&&!e.target.closest('input,textarea,select,dialog')){e.preventDefault();$('query').focus()}
 if(e.target!==$('query')||$('results').hidden||e.isComposing)return;
 const hits=$('results').querySelectorAll('a');
 if(!hits.length)return;
 if(e.key==='Enter'){hits[Math.max(cursor,0)].click();return}
 if(!['ArrowDown','ArrowUp'].includes(e.key))return;
 e.preventDefault();cursor=(cursor+(e.key==='ArrowDown'?1:-1)+hits.length)%hits.length;
 hits.forEach((item,i)=>item.setAttribute('aria-selected',String(i===cursor)));
 $('query').setAttribute('aria-activedescendant',hits[cursor].id);
 hits[cursor].scrollIntoView({block:'nearest'});
});
function toggleMenu(open){
 $('navigation').classList.toggle('open',open);
 $('menu').setAttribute('aria-expanded',String(open));
}
let preferCLI=false;
try{preferCLI=sessionStorage.getItem('preferCLI')==='1'}catch{}
function selectedWriter(){
 return model.writer==='gemma'&&!preferCLI?'gemma':'codex';
}
function updateWriter(){
 const available=model.writer==='gemma',remote=selectedWriter()==='gemma';
 $('writerChoice').value=selectedWriter();
 $('codexChoice').textContent='Codex CLI · '+model.cliModel;
 $('gemmaChoice').disabled=!available;
 $('writerNotice').hidden=!remote;
 $('writerHint').textContent=!available?'Gemma を使うには Colab 起動が必要です。':
  remote?'次の執筆から使用します。':'Colab の GPU は確保されたままです。';
 $('cliButton').textContent=remote?'執筆 · Gemma':'CLI · '+model.cliModel;
}
$('writerChoice').onchange=()=>{
 preferCLI=$('writerChoice').value==='codex';
 try{sessionStorage.setItem('preferCLI',preferCLI?'1':'0')}catch{}
 updateWriter();
};
function render(){
 toggleMenu(false);closeSearch();$('status').textContent='';
 let [page,arg,tab]=location.hash.replace(/^#\/?/,'').split('/').map(s=>{try{return decodeURIComponent(s)}catch{return ''}});
 if(page==='outline')page='plot';
 if(!page&&location.pathname==='/edit'){page='edit';arg=new URLSearchParams(location.search).get('subject')||''}
 if(!page)page='home';
 if(!arg&&records.has(page)){arg=page;page='entry'}
 if(page==='edit'&&person(arg)){page='character';tab='summary'}
 const isDetail=['character','entry'].includes(page)&&records.has(arg);
 section=isDetail||page==='edit'?(person(arg)?'people':'world'):Object.hasOwn(menus,page)?page:'home';
 nav();
 const labelText=isDetail?arg:page==='edit'?'設定編集':menus[section];
 document.title=labelText+' ｜ '+model.title;
 const form=new Map([['plot','outline'],['edit','edit'],['style','style']]).get(page);
 for(const id of ['outline','edit','style'])$(id).hidden=!online||form!==id;
 let html='';
 if(form&&!online){
  html=title(labelText)+empty('編集にはローカルサーバーを起動してください。')+
    (page==='plot'?Object.entries(model.plans).map(([i,p])=>box('第'+i+'話','<div class="pad">'+esc(p.goal)+p.events.map(e=>'<p>'+esc(e.title)+'　'+esc(e.change)+'</p>').join('')+'</div>')).join(''):'');
 }else if(page==='edit'){
  if(!worldDirty||editName!==(arg||'')){editName=arg||'';worldEditor(editName)}
  html='<div class="crumb">'+link(records.has(arg)?route(arg):path(section),arg||menus[section])+' / 設定編集</div>';
 }else if(page==='consult'){
  html=online?'':title('作品相談')+empty('相談にはローカルサーバーを起動してください。');
 }else if(page==='plot'){
  plotPage(arg?'episode':plotMode);
  const n=Number(arg)||episode||get('episode',0)||Math.max(1,...Object.keys(model.plans));
  if(episode!==n){$('episode').value=n;loadPlan()}
 }else if(page==='style'){
  html='';
 }else if(isDetail)html=detail(arg,tab);
 else if(section==='world'||section==='people')html=library(section==='people');
 else if(section==='feedback')html=online?'':empty('サーバーで開いてください。');
 else if(section==='draft')html=draftPage(arg);
 else if(section==='directions')html=directionPage(arg);
 else if(section==='truths')html=truthPage(arg);
 else if(section==='art')html=artGallery(arg);
 else if(section==='graph')html=graphPage(arg);
 else if(section==='history')html=title('変更履歴')+box('設定の変更',historyList());
 else html=home();
 $('view').innerHTML=html;
 $('writerPicker').hidden=!online||!['draft','plot','feedback'].includes(section)||(section==='plot'&&plotMode==='sheet');
 updateWriter();
 if($('addDirection'))$('addDirection').onclick=()=>editDirection();
 if($('editDirection'))$('editDirection').onclick=()=>editDirection(model.directions.find(d=>d.id===arg));
 if(section==='truths'){
  if($('addTruth'))$('addTruth').onclick=()=>editTruth();
  document.querySelectorAll('[data-truth]').forEach(b=>b.onclick=()=>editTruth(model.truths.find(t=>t.id===b.dataset.truth)));
  if(arg&&$('truth-'+arg))$('truth-'+arg).scrollIntoView({block:'center'});
 }
 if($('artFilter'))$('artFilter').onchange=e=>location.hash=path('art',e.target.value);
 if($('addArt'))$('addArt').onclick=e=>openArt(null,Number(e.currentTarget.dataset.person));
 document.querySelectorAll('[data-art-id]').forEach(b=>b.onclick=()=>openArt(model.art.find(a=>a.id===b.dataset.artId)));
 $('consultation').hidden=!online||section!=='consult';
 if(!$('consultation').hidden)openConsultation();
 $('feedbackPage').hidden=!online||section!=='feedback';
 clearTimeout(batchTimer);
 if(!$('feedbackPage').hidden){openFeedback();batchCommand('status')}
 bindWriter(online&&section==='draft'&&model.drafts.find(d=>d.id===arg&&d.episode));
 if($('addPerson'))$('addPerson').onclick=()=>editPerson('');
 if($('editPerson'))$('editPerson').onclick=()=>editPerson(arg,tab);
 if($('mode'))$('mode').onclick=()=>{cardMode=!cardMode;render()};
 bindGraph();
 if($('focus'))$('focus').onchange=()=>location.hash=path('graph',$('focus').value);
 if($('changeIntro'))$('changeIntro').onclick=()=>{
  $('intro').innerHTML='<textarea id="introText" rows="5" maxlength="5000" aria-label="あらすじ"></textarea><button id="saveIntro">保存</button> <button class="secondary" id="cancelIntro">キャンセル</button>';
  $('introText').value=model.synopsis;$('introText').focus();
  $('cancelIntro').onclick=render;
  $('saveIntro').onclick=()=>{
   const text=$('introText').value.trim();
   run('/synopsis',{text},()=>{model.synopsis=text;render()});
  };
 };
 if(section!=='home'&&page!=='edit'){
  const draft=section==='draft'&&model.drafts.find(d=>d.id===arg);
  const item={title:draft?draftTitle(draft):labelText,section:isDetail?tabs[tab]||'概要':menus[section],url:location.hash,name:isDetail?arg:null};
  put('recent',[item,...get('recent',[]).filter(r=>r.url!==item.url)].slice(0,15));
 }
}
async function refreshData(){
 try{
  const res=await fetch('/');
  if(!res.ok)throw Error();
  const doc=new DOMParser().parseFromString(await res.text(),'text/html');
  model=JSON.parse(doc.getElementById('payload').textContent);
  indexData();
  if(editName&&records.has(editName)&&!worldDirty&&section==='world'){location.hash=route(editName);editName=null}
  else render();
  $('status').textContent='変更を適用しました。';
 }catch{$('status').textContent='保存済みです。最新情報を取得するには再読み込みしてください。'}
}
$('brand').innerHTML=icon('book')+'<span>'+esc(model.title)+'</span>';
$('magnifier').innerHTML=icon('search');
$('preferences').innerHTML=icon('settings');
$('backups').hidden=!online;
$('preferences').onclick=()=>{
 $('settings').showModal();
 if(online)manageBackup('list');
};
$('menu').innerHTML=icon('menu');
$('menu').onclick=()=>toggleMenu(!$('navigation').classList.contains('open'));
$('navigation').onclick=()=>toggleMenu(false);
$('forget').onclick=()=>{put('recent',[]);if(section==='home')render();$('settings').close()};
const media=matchMedia('(prefers-color-scheme:dark)');
$('theme').value=get('theme','light');
function theme(){
 const t=$('theme').value;
 document.documentElement.dataset.theme=t==='system'?(media.matches?'dark':'light'):t;
 put('theme',t);
}
$('theme').onchange=theme;media.onchange=theme;theme();
for(const id of ['legacy','serif']){
 $(id).checked=get(id,false);
 $(id).onchange=()=>{put(id,$(id).checked);indexData();render()};
}
$('notes').value=model.notes;$('notes').oninput=()=>styleDirty=true;
window.onhashchange=()=>{window.scrollTo(0,0);render()};
indexData();render();

function snapshotLabel(file){
 const [day,time,reason]=file.split('-');
 const stamp=day.slice(0,4)+'-'+day.slice(4,6)+'-'+day.slice(6)+'T'+time.slice(0,2)+':'+time.slice(2,4)+':'+time.slice(4,6)+'Z';
 return new Date(stamp).toLocaleString('ja-JP')+' ・ '+({'plan.sqlite':'計画適用前','undo.sqlite':'計画復元前','fresh.sqlite':'完全リセット前','reset.sqlite':'リセット前','restore.sqlite':'復元前','manual.sqlite':'手動'})[reason];
}
const backupRequest=(action,body)=>portalRequest('/backup/'+action,body);
async function portalRequest(url,body={}){
 const projectId=model.projectId||'original';
 let result=await sendRequest(url,body);
 while(result.writingJob){
  await new Promise(resolve=>setTimeout(resolve,1800));
  if((model.projectId||'original')!==projectId)throw Error('作品が切り替わりました。');
  result=await sendRequest('/writer/result',{job:result.writingJob});
 }
 return result;
}
async function sendRequest(url,body){
 const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json','X-Editor':'1','X-Writer':selectedWriter(),'X-Project':model.projectId||'original'},body:JSON.stringify(body)});
 if(response.status===403)throw Error('アクセスが拒否されました（403）。Cloudflare Accessのログイン状態と、private/tunnel-origin.txt のURLを確認してください。');
 if(response.status===401)throw Error('認証が必要です。ページを開き直してログインしてください。');
 if(response.status===502)throw Error('Dev Containerと8765番ポートの転送を確認してください。');
 if(url==='/epub/export'&&response.ok&&response.headers.get('Content-Type')?.startsWith('application/epub+zip'))return response.blob();
 let result;
 try{result=await response.json()}
 catch{throw Error('サーバーの応答を読み取れませんでした（HTTP '+response.status+'）。')}
 if(!response.ok)throw Error(result.error||'サーバーを再起動して確認してください。');
 return result;
}
let backupBusy=false;
async function manageBackup(action){
 if(backupBusy)return;
 const list=$('snapshots'),status=$('backupStatus');
 const fresh=action==='fresh',title=$('freshTitle').value.trim();
 if(fresh&&!title){status.textContent='新しい作品名を入力してください。';$('freshTitle').focus();return}
 const replace=fresh||action==='reset'||action==='restore';
 if(replace){
  if(pendingDraft()||dirty||styleDirty||worldDirty||pendingMaster()||sheetDirty){status.textContent='未保存の原稿、全体構成、プロット、文体、世界設定、表現マスターを先に確認してください。';return}
  const message=fresh?'「'+model.title+'」から空の新作「'+title+'」に切り替えます。設定・原稿・プロット・文体は引き継ぎません。':action==='reset'?'人物・世界設定・相関図と設定履歴を初期データに戻します。原稿・プロット・あらすじは残ります。':
   snapshotLabel(list.value)+(/-(plan|undo)\.sqlite$/.test(list.value)?' のDBと対象原稿に戻します。':' のDBに戻します。')+'DB内の本文・プロット・あらすじ・設定履歴も置き換わります。';
  if(!confirm(message+'\n現在のDBを自動保存した後、画面を再読み込みします。未保存の入力は失われます。続けますか？'))return;
 }
 backupBusy=true;
 status.textContent='処理中です…';
 for(const id of ['backupNow','freshDb','restoreDb','resetDb','snapshots'])$(id).disabled=true;
 try{
  if(replace){
   await backupRequest(action,{confirm:action,name:list.value,title});
   history.replaceState(null,'','/#/home');location.reload();return;
  }
  if(action==='manual')await backupRequest(action);
  const {files,canReset}=await backupRequest('list');
  list.replaceChildren();
  for(const name of files)show(list,'option',snapshotLabel(name)).value=name;
  if(!files.length)show(list,'option','バックアップはありません');
  list.disabled=$('restoreDb').disabled=!files.length;
  $('resetDb').disabled=!canReset;
  status.textContent=(action==='manual'?'保存しました。':'')+(!canReset?'この作品には戻せる初期設定がありません。':'');
 }catch(e){status.textContent=e.message+' 設定を開き直して再確認してください。'}
 finally{backupBusy=false;$('backupNow').disabled=$('freshDb').disabled=false}
}
$('backupNow').onclick=()=>manageBackup('manual');
$('resetDb').onclick=()=>manageBackup('reset');
$('restoreDb').onclick=()=>manageBackup('restore');

$('freshDb').onclick=()=>manageBackup('fresh');

if(online){
 $('brand').innerHTML+=' ▾';
 $('brand').setAttribute('aria-haspopup','dialog');
 $('brand').onclick=async e=>{
  e.preventDefault();
  $('projects').showModal();
  const list=$('projectList'),status=$('projectStatus');
  list.replaceChildren();status.textContent='読み込み中…';
  try{
   const data=await portalRequest('/projects/list');
   for(const item of data.projects){
    const current=item.id===(model.projectId||'original');
    const row=show(list,'div','');
    show(row,'b',item.title);
    if(current)show(row,'small','使用中');
    else control(row,'開く',()=>changeProject('switch',item));
   }
   status.textContent='';
  }catch(err){status.textContent=err.message}
 };
 $('createProject').onclick=()=>changeProject('create',{title:$('newTitle').value.trim()});
 $('cliButton').hidden=false;
 updateWriter();
 $('cliButton').onclick=()=>{$('cliDialog').showModal();checkCli(false)};
 $('cliRefresh').onclick=()=>checkCli(false);
 $('cliTest').onclick=()=>checkCli(true);
}
let switching=false;
async function changeProject(action,item){
 const status=$('projectStatus');
 if(switching)return;
 if(!item.title){status.textContent='作品名を入力してください。';return}
 if(pendingDraft()||dirty||styleDirty||worldDirty||pendingMaster()||sheetDirty){status.textContent='未保存の原稿、全体構成、プロット、文体、世界設定、表現マスターを確認してください。';return}
 const verb=action==='create'?'を新規作成します':'に切り替えます';
 if(!confirm('「'+item.title+'」'+verb+'。未保存の入力や試作は失われます。続けますか？'))return;
 switching=true;status.textContent='作品を開いています…';
 try{
  await portalRequest('/projects/'+action,item);
  history.replaceState(null,'','/#/home');location.reload();
 }catch(err){status.textContent=err.message;switching=false}
}
async function checkCli(test){
 const status=$('cliStatus'),info=$('cliInfo');
 if($('cliRefresh').disabled)return;
 $('cliRefresh').disabled=$('cliTest').disabled=true;
 status.textContent=test?'モデルの応答を待っています…':'CLI と物語DBを確認中…';
 try{
  if(test){
   const data=await portalRequest('/cli/test');
   $('modelReply').textContent=data.result+' ・ '+new Date().toLocaleTimeString('ja-JP');
  }else{
   const data=await portalRequest('/cli/status');
   info.replaceChildren();
   for(const [key,value] of [['アシスト',data.model],['執筆',selectedWriter()==='gemma'?model.writerModel:data.model],
    ...(data.writerSession?[['Colab セッション',data.writerSession],['Colab の状態',data.writerStatus]]:[]),['CLI バージョン',data.version],['認証',data.auth],['物語DB（MCP）',data.mcp],['モデル応答','未確認']]){
    show(info,'dt',key);
    const field=show(info,'dd',value);
    if(key==='モデル応答')field.id='modelReply';
   }
  }
  status.textContent='確認時刻 '+new Date().toLocaleTimeString('ja-JP');
 }catch(err){status.textContent=err.message}
 finally{$('cliRefresh').disabled=false;$('cliTest').disabled=!$('modelReply')}
}

function editPerson(name,tab){
 const modal=$('personEditor'),inputs=$('personInputs'),msg=$('personMessage');
 const own=new Map(facts(name).map(r=>[r.predicate,r]));
 const existing=(a,b)=>own.has(a)?a:own.has(b)?b:a;
 const voice=['一人称','二人称',existing('口調','話し方'),'語尾','台詞例'];
 const basic=['概要',existing('基本性格','性格'),existing('外見','容姿'),'呼び名','所属','身分','役職','価値観'];
 const extra=[...own.keys()].filter(k=>!voice.includes(k)&&!basic.includes(k));
 const fields=[],token=model.editToken;
 $('personHeading').textContent=name?name+' の設定編集':'登場人物を追加';
 $('savePerson').textContent=name?'変更を保存':'登録';
 inputs.replaceChildren();msg.textContent='';
 function group(title,keys){
  if(!keys.length)return;
  show(inputs,'h3',title);
  const grid=show(inputs,'div','');grid.className='personGrid';
  for(const key of keys){
   const row=own.get(key),old=legacy(row||{}),initial=row&&!old?row.value:'';
   const item=show(grid,'label','');
   show(item,'span',label(key)+(old?'（旧稿のみ）':''));
   const field=show(item,'textarea','');
   field.value=initial;field.maxLength=3000;
   field.rows=['概要','基本性格','性格','台詞例','外見','容姿'].includes(key)||initial.length>40?4:2;
   if(field.rows===4)item.className='wide';
   field.placeholder=old?'新しく入力すると確定設定になります':'未登録';
   if(row?.target&&!old)show(item,'small','参照先を維持　'+row.target);
   fields.push({key,field,initial});
  }
 }
 if(tab==='voice')group('話し方',voice);
 group('基本情報',basic);
 if(tab!=='voice')group('話し方',voice);
 group('その他の設定',extra);
 const appearance=fields.find(f=>f.key===existing('外見','容姿')).field;
 const nameField=$('personName');nameField.value=name;
 const picture=portraitEditor(name,appearance);
 const changed=()=>fields.filter(f=>f.field.value.trim()!==f.initial.trim());
 let saving=false;
 const suggest=$('suggestProfile'),ideas=$('profileIdeas'),status=$('profileStatus');
 ideas.replaceChildren();status.textContent='';suggest.disabled=false;
 const canonical=k=>({性格:'基本性格',容姿:'外見',話し方:'口調'})[k]||k;
 const profile=fields.filter(f=>!extra.includes(f.key));
 suggest.onclick=async()=>{
  const who=nameField.value.trim();
  if(!who){status.textContent='人物名を入力してください。';nameField.focus();return}
  const values=Object.fromEntries(profile.map(f=>[canonical(f.key),f.field.value.trim()]));
  const empty=profile.filter(f=>!f.initial&&!f.field.value.trim());
  if(!empty.length){status.textContent='提案できる空欄はありません。';return}
  suggest.disabled=true;status.textContent='提案を作成中…';ideas.replaceChildren();
  try{
   const {suggestions}=await portalRequest('/character/suggest',{name:who,source:name,token,values});
   if(suggest.onclick!==handler||who!==nameField.value.trim())return;
   let count=0;
   for(const f of empty){
    const text=suggestions[canonical(f.key)];
    if(!text||f.field.value.trim())continue;
    count++;
    const row=show(ideas,'article','');
    show(row,'strong',label(f.key));show(row,'p',text);
    const accept=control(row,'入力欄に反映',()=>{
     if(who!==nameField.value.trim()){status.textContent='名前が変わりました。再提案してください。';return}
     if(f.field.value.trim()){status.textContent='入力済みのため反映できません。';return}
     f.field.value=text;accept.disabled=true;accept.textContent='反映済み';
     status.textContent='反映した内容は編集できます。まだ保存されていません。';
    });
    accept.type='button';
   }
   status.textContent=count?count+'件の提案があります。採用する項目を選んでください。':'空欄への提案はありません。';
  }catch(error){if(suggest.onclick===handler)status.textContent=error.message}
  finally{if(suggest.onclick===handler)suggest.disabled=false}
 };
 const handler=suggest.onclick;
 nameField.oninput=()=>{ideas.replaceChildren();status.textContent=''};
 const cancel=()=>{
  if(!saving&&!picture.busy&&(!(changed().length||nameField.value.trim()!==name||picture.changed||picture.pending)||confirm('入力した変更を破棄しますか？')))modal.close();
 };
 $('cancelPerson').onclick=cancel;
 modal.oncancel=e=>{e.preventDefault();cancel()};
 $('personForm').onsubmit=async e=>{
  e.preventDefault();
  if(saving||picture.busy)return;
  const edits=changed(),newName=nameField.value.trim();
  if(!newName){msg.textContent='人物名を入力してください。';return}
  if(picture.pending&&!confirm('外見の提案が未反映です。提案を破棄して保存しますか？'))return;
  if(!edits.length&&newName===name&&!picture.changed){msg.textContent='変更された項目はありません。';return}
  const blank=edits.find(f=>!f.field.value.trim());
  if(blank){msg.textContent=label(blank.key)+' は空欄にできません。';blank.field.focus();return}
  const values=Object.fromEntries(edits.map(f=>[f.key,f.field.value.trim()]));
  saving=true;$('savePerson').disabled=true;msg.textContent='保存中…';
  nameField.readOnly=true;$('portraitPanel').inert=true;
  for(const f of fields)f.field.readOnly=true;
  try{
   const payload={name,token,values};
   if(!name)payload.name=newName;else if(newName!==name)payload.newName=newName;
   if(picture.changed)payload.portrait=picture.data;
   await portalRequest(name?'/character/save':'/character/create',payload);
   modal.close();await refreshData();
   if(newName!==name&&records.has(newName)){
    put('recent',get('recent',[]).filter(r=>r.name!==name));
    location.hash=route(newName,tab||'summary');
   }
  }catch(error){msg.textContent=error.message}
  finally{
   saving=false;$('savePerson').disabled=false;nameField.readOnly=false;$('portraitPanel').inert=false;
   for(const f of fields)f.field.readOnly=false;
  }
 };
 modal.showModal();modal.scrollTop=0;(name?fields[0].field:nameField).focus();
}

async function readPortrait(file){
 if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>16*1024*1024)
  throw Error('16MB以内のJPEG・PNG・WebP画像を選択してください。');
 const bitmap=await createImageBitmap(file);
 try{
  const canvas=document.createElement('canvas');
  const ratio=Math.min(1,1280/Math.max(bitmap.width,bitmap.height));
  canvas.width=Math.max(1,Math.round(bitmap.width*ratio));
  canvas.height=Math.max(1,Math.round(bitmap.height*ratio));
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
  const data=canvas.toDataURL('image/jpeg',0.88);
  if(data.length>2666600)throw Error('画像を小さくして再度選択してください。');
  return data;
 }finally{bitmap.close()}
}
function portraitEditor(name,field){
 const original=Object.hasOwn(model.portraits||{},name)?model.portraits[name]:null;
 const state={data:original,busy:false,pending:false,get changed(){return this.data!==original}};
 const file=$('portraitFile'),img=$('portraitPreview'),text=$('portraitText'),status=$('portraitStatus');
 const proposal=$('portraitProposal'),analyze=$('describePortrait'),remove=$('removePortrait');
 $('portraitPanel').open=false;file.value='';
 function busy(value){
  state.busy=value;file.disabled=$('savePerson').disabled=value;
  analyze.disabled=remove.disabled=value||!state.data;
  $('usePortrait').disabled=$('appendPortrait').disabled=value;
 }
 function display(data){
  state.data=data;state.pending=false;img.hidden=!data;
  if(data)img.src=data;else img.removeAttribute('src');
  proposal.hidden=true;text.value='';status.textContent='';busy(false);
 }
 display(original);
 file.onchange=async()=>{
  const image=file.files[0];if(!image)return;
  busy(true);status.textContent='画像を読み込んでいます…';
  try{display(await readPortrait(image))}
  catch(e){status.textContent='画像を読み込めません。'+e.message}
  finally{busy(false);file.value=''}
 };
 remove.onclick=()=>display(null);
 analyze.onclick=async()=>{
  if(state.pending&&!confirm('現在の提案を作り直しますか？'))return;
  busy(true);status.textContent='外見の特徴を読み取っています…';
  try{
   const data=await portalRequest('/character/describe',{portrait:state.data});
   text.value=data.description;proposal.hidden=false;state.pending=true;
   status.textContent='文章を確認し、外見欄に反映または追記してください。';
   text.focus();
  }catch(e){status.textContent=e.message}
  finally{busy(false)}
 };
 text.oninput=()=>state.pending=true;
 function apply(append){
  const next=(append&&field.value.trim()?field.value.trim()+'\n':'')+text.value.trim();
  if(!text.value.trim()||next.length>3000){status.textContent='外見は合計1〜3000文字で入力してください。';return}
  if(!append&&field.value.trim()&&!confirm('現在の外見欄を提案で置き換えますか？'))return;
  field.value=next;state.pending=false;proposal.hidden=true;
  status.textContent='外見欄に反映しました。「変更を保存」で確定します。';
  field.focus();field.scrollIntoView({block:'center'});
 }
 $('usePortrait').onclick=()=>apply(false);
 $('appendPortrait').onclick=()=>apply(true);
 return state;
}

function artGallery(filter='',embedded=false){
 const persons=model.entities.filter(e=>person(e.name));
 const id=Number(filter);
 const all=model.art||[];
 const items=all.filter(a=>filter==='none'?!a.tags.length:!id||a.tags.includes(id));
 const options=persons.map(p=>'<option value="'+p.id+'" '+(p.id===id?'selected':'')+'>'+esc(p.name)+'</option>').join('');
 const picker=embedded?'':'<select id="artFilter" aria-label="人物で絞り込み"><option value="">すべての人物</option><option value="none" '+(filter==='none'?'selected':'')+'>タグなし</option>'+options+'</select>';
 const tools='<div class="bar">'+picker+(online?'<button id="addArt" data-person="'+(id||0)+'">＋ 画像を追加</button>':'')+'</div>';
 const cards=items.map(a=>{
  const tags=a.tags.map(t=>model.entities.find(e=>e.id===t)).filter(Boolean).map(p=>person(p.name)?link(route(p.name,'art'),p.name,'pill'):'<span class="pill">'+esc(p.name)+'</span>').join(' ');
  return '<article class="box artCard"><button class="artOpen" data-art-id="'+esc(a.id)+'"><img loading="lazy" alt="" src="'+esc(a.src)+'"><strong>'+esc(a.title)+'</strong></button><div>'+ (tags||'<small>タグなし</small>')+'</div></article>';
 }).join('');
 return (embedded?tools:title('コンセプトアート　'+items.length,tools))+
  (cards?'<div class="artGrid">'+cards+'</div>':empty('画像はまだありません。'));
}

function openArt(item,personId){
 const dialog=$('artDialog'),file=$('artFile'),preview=$('artPreview'),name=$('artName');
 const msg=$('artMessage'),tags=$('artTags'),search=$('artSearch');
 const selected=new Set(item?item.tags:personId?[personId]:[]);
 $('artHeading').textContent=item?'コンセプトアート':'画像を追加';
 $('artUpload').hidden=!!item;$('artDelete').hidden=!item||!online;
 $('artSave').hidden=!online;name.readOnly=!online;
 file.value='';name.value=item?.title||'';search.value='';msg.textContent='';
 preview.hidden=!item;preview.removeAttribute('src');
 if(item)preview.src=item.src;
 const people=model.entities.filter(p=>person(p.name)||selected.has(p.id));
 function draw(){
  tags.replaceChildren();
  if(!people.length)show(tags,'small','登場人物を登録するとタグを付けられます。');
  for(const p of people){
   if(!p.name.includes(search.value.trim())&&!selected.has(p.id))continue;
   const label=show(tags,'label',''),check=show(label,'input','');
   check.type='checkbox';check.checked=selected.has(p.id);check.disabled=!online;
   check.onchange=()=>check.checked?selected.add(p.id):selected.delete(p.id);
   show(label,'span',p.name);
  }
 }
 search.oninput=draw;draw();
 let image=null,busy=false;
 function lock(value){
  busy=value;$('artForm').inert=value;
 }
 file.onchange=async()=>{
  const f=file.files[0];image=null;preview.hidden=true;
  if(!f)return;
  lock(true);msg.textContent='画像を読み込み中…';
  try{
   image=await readPortrait(f);preview.src=image;preview.hidden=false;
   if(!name.value.trim())name.value=f.name.replace(/\.[^.]+$/,'').slice(0,150);
   msg.textContent='';
  }catch(e){msg.textContent=e.message}
  finally{lock(false)}
 };
 async function submit(remove){
  if(!online||busy)return;
  if(!item&&!image){msg.textContent='画像を選択してください。';return}
  if(remove&&!confirm('「'+item.title+'」を削除しますか？ 人物設定は残ります。'))return;
  const body=item?{id:item.id,revision:item.revision}:{image};
  if(!remove)Object.assign(body,{title:name.value,tags:[...selected]});
  lock(true);msg.textContent='処理中…';
  try{
   await portalRequest(remove?'/art/delete':'/art/save',body);
   dialog.close();await refreshData();
  }catch(e){msg.textContent=e.message}
  finally{lock(false)}
 }
 $('artForm').onsubmit=e=>{e.preventDefault();return submit(false)};
 $('artDelete').onclick=()=>submit(true);
 $('artClose').onclick=()=>dialog.close();
 dialog.oncancel=e=>{if(busy)e.preventDefault()};
 dialog.showModal();dialog.scrollTop=0;
}

function truthPage(active){
 const items=model.truths||[];
 const tools=online?'<button id="addTruth">＋ 真実を追加</button>':'';
 return title('絶対の真実　'+items.length,tools)+
  '<div class="stack"><div class="box pad"><p>作者が決めた、作品世界で必ず成り立つ事実です。登場人物の嘘や思い違いとは区別します。</p>'+
  '<p class="muted">設定提案・プロット・執筆・相談・原稿分析時にAIに送信し、通常の設定より優先するよう指示します。「読者には伏せる」内容も作者用画面とAIには表示されます。</p></div>'+
  (items.map((t,i)=>'<article id="truth-'+esc(t.id)+'" class="box pad truthItem'+(active===t.id?' selected':'')+'"><div class="row"><strong>真実 '+String(i+1).padStart(2,'0')+'</strong><span class="pill">'+
    (t.secret?'読者には伏せる':'明かしてよい')+'</span>'+(online?'<button class="secondary" data-truth="'+esc(t.id)+'">編集</button>':'')+
    '</div><p>'+esc(t.statement)+'</p>'+relatedDirections(d=>d.truth===t.id)+'</article>').join('')||empty('まだ登録されていません。物語の前提や、事件の真相を一つずつ登録できます。'))+'</div>';
}
function editTruth(item){
 const dialog=$('truthDialog'),form=$('truthForm'),text=$('truthText'),secret=$('truthSecret'),error=$('truthError');
 $('truthHeading').textContent=item?'真実を編集':'真実を追加';
 text.value=item?.statement||'';secret.value=item?.secret===false?'no':'yes';
 $('truthDelete').hidden=!item;error.textContent='';
 const cancel=()=>{if(!form.inert&&((text.value===(item?.statement||'')&&(secret.value==='yes')===(item?.secret??true))||confirm('入力した変更を破棄しますか？')))dialog.close()};
 $('truthCancel').onclick=cancel;
 dialog.oncancel=e=>{e.preventDefault();cancel()};
 async function save(remove){
  if(form.inert)return;
  if(remove&&!confirm('この真実を削除しますか？ 今後の執筆では前提として参照されなくなります。'))return;
  const payload=item?{id:item.id,revision:item.revision}:{};
  if(!remove)Object.assign(payload,{statement:text.value.trim(),secret:secret.value==='yes'});
  form.inert=true;error.textContent='';
  try{
   await portalRequest(remove?'/truths/delete':'/truths/save',payload);
   dialog.close();await refreshData();
   if(remove)location.hash=path('truths');
  }catch(e){error.textContent=e.message}
  finally{form.inert=false}
 }
 form.onsubmit=e=>{e.preventDefault();return save(false)};
 $('truthDelete').onclick=()=>save(true);
 dialog.showModal();text.focus();
}
