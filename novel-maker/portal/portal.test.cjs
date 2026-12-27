const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const base = __dirname+'/../';
function load(html,model) {
  const elements={};
  class Element{
    constructor(){this.classList={toggle(){},contains(){return false}};this.value='';this.innerHTML='';this.textContent=''}
    setAttribute(k,v){this[k]=v}
    removeAttribute(k){delete this[k]}
    replaceChildren(){}
    append(){}
    focus(){}
  }
  for(const m of html.matchAll(/ id="([\w-]+)"/g))elements[m[1]]=new Element();
  elements.payload.textContent=JSON.stringify(model);
  const document={getElementById:id=>elements[id],documentElement:{dataset:{}},addEventListener(){},querySelectorAll:()=>[],createElement:()=>new Element()};
  const win={document,scrollTo(){},location:{pathname:'/',protocol:'http:',hash:''},matchMedia:()=>({matches:false}),
    fetch:async()=>({ok:true,json:async()=>({events:[],goal:'',revision:0})})};
  win.window=win;
  vm.runInNewContext(html.split('<script>')[1].split('</script>')[0],win);
  function visit(url){win.location.hash=url;win.onhashchange();return elements.view.innerHTML}
  return {elements,visit};
}
const html=fs.readFileSync(base+'wiki.html','utf8')
 .replace('__FORMS__',fs.readFileSync(base+'edit.html','utf8'))
 .replace('__EDITOR__',fs.readFileSync(base+'portal/editor.js','utf8'))
 .replace('__APP__',fs.readFileSync(base+'portal/app.js','utf8'));
const data={title:'テスト',notes:'',synopsis:'',plans:{},logs:[],drafts:[{id:'a',episode:1,body:'遠い海'}],rows:[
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
 assert.match(visit('#/draft/a'),/遠い海/);
 for(const tab of ['summary','relations','events','sources','history','voice'])assert.match(visit('#/character/澪/'+tab),/設定編集/);
 const old=e.view.innerHTML;
 assert.match(old,/僕/);
 e.query.value='灯台';e.query.oninput();
 assert.match(e.results.innerHTML,/港/);
 assert.equal(e.view.innerHTML,old);
 visit('#/edit/澪');assert.equal(e.request.value,'澪の');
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
