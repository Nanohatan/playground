const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const source=fs.readFileSync(__dirname+'/../portal/vn.js','utf8');
const {parseGame,gameStep}=require('node:vm').runInNewContext(source.split('const vn=')[0]+';({parseGame,gameStep})');
const example=fs.readFileSync(__dirname+'/../docs/game-scenario-mode.md','utf8').split('```')[1].slice(4);

test('設計書の水門を往復すると状態で行動が変わり、元の選択は変わらない',()=>{
 const g=parseGame(example);
 assert.equal(g.errors.length,0);
 assert.equal(g.scenes.get('gate').trigger,'水門を調べる');
 const choose=(p,i)=>gameStep(g,p,g.scenes.get(p.choices[i].to).index);
 const first=gameStep(g);
 assert.equal(first.choices[0].to,'office');
 const pickup=choose(first,0);
 const second=gameStep(g,pickup,pickup.next);
 assert.equal(second.choices[0].to,'open');
 assert.equal(first.flags.size,0);
 const result=choose(second,0);
 assert.equal(result.flags.has('開通'),true);
 assert.equal(result.flags.has('鍵'),false);
 assert.equal(choose(first,1).op.kind,'end');
});
test('表示の蓄積、消去、入力待ちと台詞の行位置',()=>{
 const text='# 題名\n【作者メモ】\n@bg 夜.png\n人「🌙」\n\n地の文\n続き\n@clear\n次\n@hold\n@wait 1.5';
 const g=parseGame(text);
 let p=gameStep(g);
 assert.equal(p.op.speaker,'人');assert.equal(p.op.start,text.indexOf('人'));
 assert.equal(p.bg,'夜.png');
 const next=()=>p=gameStep(g,p,p.next);
 assert.equal(next().op.text,'地の文\n続き');assert.equal(p.pages.prev.op.text,'🌙');
 assert.equal(next().pages.prev,null);assert.equal(next().pages,null);
 assert.equal(next().op.kind,'wait');assert.equal(next().op.kind,'end');
});
test('未定義の移動・重複・命令、操作なしの循環、選択肢消失',()=>{
 assert.equal(parseGame('## a\n## a\n@jump nowhere\n@eval x').errors.length,3);
 assert.match(gameStep(parseGame('## a\n@jump a')).error,/循環/);
 assert.match(gameStep(parseGame('## a\n▶ 行く → a {鍵}')).error,/行動/);
});
