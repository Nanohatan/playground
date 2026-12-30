function relatedDirections(match){
 const items=(model.directions||[]).filter(match);
 return items.length?box('関連する展開方針',items.map(d=>listItem(path('directions',d.id),d.title,d.status)).join('')):'';
}

function directionPage(id){
 const items=model.directions||[],d=items.find(x=>x.id===id);
 if(!d){
  const rows=items.map(x=>'<tr><td>'+link(path('directions',x.id),x.title)+'</td><td>'+esc(x.kind)+'</td><td>'+esc(x.timing||'未定')+'</td><td>'+esc(x.priority)+'</td><td><span class="pill">'+esc(x.status)+'</span></td></tr>');
  return title('展開方針　'+items.length,online?'<button id="addDirection">＋ 方針を追加</button>':'')+
   '<div class="stack"><p>将来実現したいことを登録します。作品相談にはすべての方針を、プロットと原稿分析には保留・完了以外の方針を共有します。</p>'+
   (rows.length?'<div class="box scroll"><table><thead><tr><th>方針</th><th>種類</th><th>実現時期</th><th>優先度</th><th>状態</th></tr></thead><tbody>'+rows.join('')+'</tbody></table></div>':empty('タイトルと到達点だけで登録できます。'))+'</div>';
 }
 const linked=model.truths.find(t=>t.id===d.truth);
 const people=d.people.map(id=>model.entities.find(p=>p.id===id)).filter(Boolean);
 const paused=['完了','保留'].includes(d.status);
 const details=entries=>fields(entries.map(([predicate,value])=>({predicate,value:value||'未指定'})));
 return link(path('directions'),'‹ 展開方針')+title(d.title,online?'<button id="editDirection">編集</button>':'')+
  grid(box('到達点','<div class="pad dirText">'+esc(d.goal)+'</div>')+
   box('進め方',details([['現状',d.current],['実現時期',d.timing],['開示対象',d.audience]]))+
   box('本文執筆への指定',details([['今回の範囲',d.scope],['制約',d.limits]])+
    '<p class="pad muted">'+(paused?'作品相談だけに共有します。':d.scope||d.limits?'変更するまで毎回、この指定と関連人物を本文生成・推敲に送ります。':'指定が空のため、本文生成・推敲にはこの方針を送りません。')+'</p>'),
   box('方針の概要',details([['種類',d.kind],['優先度',d.priority],['状態',d.status]]))+
   box('関連人物',people.map(p=>person(p.name)?listItem(route(p.name),p.name,''):'<p class="pad">'+esc(p.name)+'</p>').join('')||empty())+
   box('関連する真実',linked?listItem(path('truths',linked.id),linked.statement,linked.secret?'読者には伏せる指定が優先されます':'明かしてよい'):empty()));
}

function editDirection(item){
 const dialog=$('directionDialog'),form=$('directionForm'),error=$('dirError');
 const input=k=>$('dir'+k[0].toUpperCase()+k.slice(1));
 const keys=['title','goal','current','scope','limits','timing','audience','kind','priority','status'];
 $('directionHeading').textContent=item?'展開方針を編集':'展開方針を追加';
 $('dirDelete').hidden=!item;error.textContent='';
 for(const [key,options] of Object.entries(model.directionOptions)){
  input(key).replaceChildren();
  for(const option of options)show(input(key),'option',option).value=option;
 }
 for(const k of keys)input(k).value=item?.[k]??model.directionOptions[k]?.[0]??'';
 const selected=new Set(item?.people||[]),tags=$('dirPeople');
 tags.replaceChildren();
 for(const p of model.entities.filter(e=>person(e.name)||selected.has(e.id))){
  const label=show(tags,'label',''),check=show(label,'input','');
  check.type='checkbox';check.checked=selected.has(p.id);
  check.onchange=()=>check.checked?selected.add(p.id):selected.delete(p.id);
  show(label,'span',p.name);
 }
 if(!tags.children.length)show(tags,'small','登場人物を登録すると選べます。');
 const truth=input('truth');
 truth.replaceChildren();show(truth,'option','なし').value='';
 for(const t of model.truths)show(truth,'option',t.statement).value=t.id;
 truth.value=item?.truth||'';
 function update(){
  const t=model.truths.find(t=>t.id===truth.value);
  $('dirAudienceLabel').hidden=!t&&input('kind').value!=='情報開示'&&!input('audience').value;
  $('dirWarning').textContent=t?.secret?'この真実は「読者には伏せる」が優先されます。開示する際は真実の指定も変更してください。':'';
 }
 truth.onchange=input('kind').onchange=update;update();
 let dirty=false;
 form.oninput=()=>dirty=true;
 const cancel=()=>{if(!form.inert&&(!dirty||confirm('入力を破棄しますか？')))dialog.close()};
 $('dirCancel').onclick=cancel;
 dialog.oncancel=e=>{e.preventDefault();cancel()};
 async function submit(remove){
  if(form.inert||remove&&!confirm('この展開方針を削除しますか？ 関連人物と真実は残ります。'))return;
  const body=item?{id:item.id,revision:item.revision}:{};
  if(!remove){
   for(const k of keys)body[k]=input(k).value.trim();
   body.truth=truth.value||null;body.people=[...selected];
  }
  form.inert=true;error.textContent='';
  try{
   const result=await portalRequest(remove?'/directions/delete':'/directions/save',body);
   dialog.close();await refreshData();
   location.hash=remove?path('directions'):path('directions',result.id);
  }catch(e){error.textContent=e.message}
  finally{form.inert=false}
 }
 form.onsubmit=e=>{e.preventDefault();return submit(false)};
 $('dirDelete').onclick=()=>submit(true);
 dialog.showModal();dialog.scrollTop=0;input('title').focus();
}
