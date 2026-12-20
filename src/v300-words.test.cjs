'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const W=require('../app/words'),D=require('../app/decoder'),fs=require('node:fs');const n=W.load(fs.readFileSync(require.resolve('../app/words-en.txt'),'utf8'));
const make=(word)=>[...word].map((rawId,i)=>({rawId,pt:D.LETTER_POS[rawId],t:i*130+100,strength:.41,candidates:[{id:rawId,prob:.95}]}));
const weak=[{t:425,candidates:[{id:'l'}]}];

test('Symmetric delete vocabulary supports a missed key, an extra key, swap and substitution',()=>{
 assert.ok(n>=82000);
 for(const [typo,correct,op] of [['helo','hello','insert'],['helllo','hello','delete'],['wrold','world','transpose'],['worle','world','substitute']]){
   const a=W.decode(make(typo));
   assert.ok(a.suggestions.includes(correct),typo);assert.equal(a.best,typo);assert.equal(a.reason,op);
 }
});
test('F/G evidence permits from, known spellings and unsupported guesses remain literal',()=>{
 const taps=make('grom');
 assert.equal(W.decode(taps).best,'grom');taps[0].candidates.push({id:'f',prob:.38});
 assert.equal(W.decode(taps).best,'from');assert.equal(W.decode(taps).suggestions[0],'grom');
 assert.equal(W.decode(make('form')).best,'form');
 assert.equal(W.decode(taps,[],{mode:'suggest'}).best,'grom');
});
test('missed L must fall between the relevant strokes, without silent auto training',()=>{
 const t=make('helo'),orig=JSON.stringify(t);
 assert.equal(W.decode(t,weak).best,'hello');
 assert.equal(W.decode(t,[{...weak[0],t:112}]).best,'helo');
 assert.equal(W.decode(t,[{...weak[0],t:5000}]).best,'helo');
 assert.equal(W.decode(t,[{...weak[0],method:'coupled'}]).best,'helo');
 assert.equal(JSON.stringify(t),orig);
 const events=t.map(r=>({...r,id:r.rawId,point:r.pt}));
 assert.equal(W.compose(events,weak).text,'helo');
 events.push({id:'Space'});assert.equal(W.compose(events,weak).text,'hello ');
 assert.equal(W.compose(events,weak,false).text,'helo ');
});
test('literal mode, pinyin, paths, mixed case and numeric tokens cannot be rewritten',()=>{
 for(const opts of [{mode:'literal'},{mode:'pinyin'},{prefix:'https://'}, {typed:'HelO'}, {prefix:'id_'},{prefix:'1234'}, {prefix:'a@'}, {suffix:'.exe'}]){
  const r=W.decode(make('helo'),weak,opts);assert.equal(r.best,'helo');assert.deepEqual(r.suggestions,[]);
 }
 for(const word of ['nihao','woshi','zhongguo','xiexie','shanghai','1234','www.example.net'])assert.equal(W.decode(make(word)).best,word);
});
test('remote responses have no authority to invent text, commands or indexes',()=>{
 for(const i of [-1,2,3.14,'1',{},null])assert.equal(W.rerank('helo',['hello'],i),null);
 assert.deepEqual(W.rerank('helo',['hello'],1),['hello','helo']);
 for(const word of ['hi\nthere','name@domain','1234','1','a.com'])assert.equal(W.rerank('helo',[word],0),null);
});
