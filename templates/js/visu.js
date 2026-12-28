/* ---------- visualisation : voir l'échiquier dans sa tête ---------- */
// Quatre exercices, du plus simple au plus proche d'une partie : connaître l'échiquier (sans le voir), reconstruire une
// position montrée quelques secondes, suivre une suite de coups sur un échiquier figé, puis la suivre quand les pièces
// s'effacent. Une question porte sur ce qu'on voit, jamais sur le meilleur coup : une erreur vient donc de la vision.
// La difficulté monte après VI_UP réussites de suite et redescend après VI_DOWN échecs.
// srs.visu = {t, ex, d:{exercice: difficulté}, h:[[date, exercice, difficulté, réussi]…]}.
const VI_UP=3,VI_DOWN=2,VI_HISTORY=400,VI_RECENT=30,VI_FADE_SEC=15;
const VI_MEM=[4,6,8,10,14,18,24,32],VI_SUIVI=[2,3,4,5,6,8,10];
const VI_FADE=[['pions',2],['pions',4],['vide',2],['vide',4],['vide',6],['coups',6],['coups',8],['coups',10],['coups',14]];
const viMemSec=n=>n<14?10:n<24?15:20;
const VI_EX={
 ech:{nom:tx('1. L\'échiquier'),diff:[tx('Couleur des cases'),tx('+ Diagonales'),tx('+ Trajets du cavalier')],
  but:tx('Sans échiquier : la couleur d\'une case, les diagonales, les trajets du cavalier. Le but est de répondre sans réfléchir.')},
 mem:{nom:tx('2. La mémoire'),diff:VI_MEM.map(n=>n===32?tx('Toutes les pièces'):tx('{n} pièces',{n})),
  but:tx('Une position s\'affiche quelques secondes, puis tu la reconstruis. Regarde des groupes (roi et ses pions, pièces qui se défendent), pas des pièces isolées.')},
 suivi:{nom:tx('3. Le suivi'),diff:VI_SUIVI.map(n=>tx('{n} demi-coups',{n})),
  but:tx('L\'échiquier ne bouge pas : joue les coups dans ta tête, puis réponds sur la position d\'arrivée.')},
 efface:{nom:tx('4. L\'effacement'),diff:VI_FADE.map(([k,n])=>k==='pions'?tx('Pièces en pions, {n} demi-coups',{n}):k==='vide'?tx('Échiquier vide, {n} demi-coups',{n}):tx('Coups seuls, {n} demi-coups',{n})),
  but:tx('Comme le suivi, mais les pièces disparaissent : d\'abord remplacées par des pions, puis effacées, puis il ne reste que les coups depuis le début de la partie.')}};
const VI_NOM={wk:tx('le roi blanc'),wq:tx('la dame blanche'),wr:tx('la tour blanche'),wb:tx('le fou blanc'),wn:tx('le cavalier blanc'),wp:tx('un pion blanc'),
 bk:tx('le roi noir'),bq:tx('la dame noire'),br:tx('la tour noire'),bb:tx('le fou noir'),bn:tx('le cavalier noir'),bp:tx('un pion noir')};
const VI_EMPTY={get:()=>null},viRand=n=>Math.floor(Math.random()*n),viIdx=s=>'abcdefgh'.indexOf(s[0])+8*(+s[1]-1);
const viIcon=k=>k?`<span class="pc ${k[0]}">${GLYPH[k[1]]}</span>`:`<small>${tx('case vide')}</small>`;
let viCur=null;
const viRec=()=>srs.visu||(srs.visu={t:0,ex:'ech',d:{},h:[]});
const viDiff=ex=>Math.min(viRec().d[ex]||0,VI_EX[ex].diff.length-1);

/* ----- parties qui fournissent les positions : joueurs forts, et les 10 premiers coups des tiennes ----- */
const viOwn=()=>D.games.filter(g=>g.coups&&g.coups.split(' ').length>=2);
// {G après skip demi-coups, line : les coups suivants} ; null si aucune partie n'est assez longue
function viGame(skip,len,own){const O=viOwn().filter(g=>g.coups.split(' ').length>=skip+len);
 const P=PARTIES.filter(p=>p.m.split(' ').length>=skip+len),mine=O.length&&(!P.length||own&&Math.random()<.5);if(!mine&&!P.length)return null;
 const x=mine?O[viRand(O.length)]:P[viRand(P.length)],moves=(mine?x.coups:x.m).split(' '),G=new Chess();
 const last=moves.length-len,q=own?skip:skip+viRand(last-skip+1),play=m=>mine?G.move(m,{sloppy:true}):dvUci(G,m);
 for(let i=0;i<q;i++)if(!play(moves[i]))return null;
 const start=G.fen(),line=[];for(let i=q;i<q+len;i++){const m=play(moves[i]);if(!m)return null;line.push(m)}
 return {start,line,G}}
const viPieces=G=>boardOf(G).map((p,i)=>p?{k:p.color+p.type,sq:sqName(i)}:null).filter(Boolean);
function viSource(len,max){let best=null;   // max : pièces au plus, si une partie le permet (échiquier vide)
 for(let t=0;t<10;t++){const x=viGame(8,len,false)||viGame(0,len,false);if(!x)continue;const n=viPieces(x.G).length;
  if(!best||n<best.n)best={...x,n};if(!max||n<=max)break}
 return best}

/* ----- questions sur la position d'arrivée ----- */
const viControl=(G,c,sq)=>{const B=boardOf(G);return B.map((p,i)=>p&&p.color===c&&attacksFrom(B,i).includes(viIdx(sq))?sqName(i):null).filter(Boolean)};
const VI_ASK={
 // que contient une case touchée par la suite (pas par le dernier coup, trop facile)
 piece(x){const last=x.line[x.line.length-1],all=[...new Set(x.line.flatMap(m=>[m.from,m.to]))],far=all.filter(s=>s!==last.from&&s!==last.to),L=far.length?far:all;
  const sq=L[viRand(L.length)],p=x.G.get(sq),v=p?p.color+p.type:'';
  return {q:tx('Qu\'y a-t-il en {sq} ?',{sq:`<b>${sq}</b>`}),v,zone:[sq],opts:['','wk','wq','wr','wb','wn','wp','bk','bq','br','bb','bn','bp'].map(k=>[k,viIcon(k)]),
   why:p?tx('En {sq} : {p}.',{sq,p:VI_NOM[v]}):tx('La case {sq} est vide.',{sq})}},
 // où est une pièce unique de son espèce qui a bougé pendant la suite
 ou(x){const P=viPieces(x.G),moved=new Set(x.line.slice(0,-1).map(m=>m.color+m.piece));
  const L=P.filter(p=>p.k[1]!=='p'&&moved.has(p.k)&&P.filter(o=>o.k===p.k).length===1);if(!L.length)return null;
  const p=L[viRand(L.length)];return {q:tx('Où est {p} ? Clique sur sa case.',{p:`<b>${VI_NOM[p.k]}</b>`}),v:p.sq,zone:[p.sq],click:true,why:tx('Sa case : {sq}.',{sq:p.sq})}},
 // qui contrôle une case, quand la suite a changé la réponse
 controle(x){const S=new Chess(x.start),L=[];
  for(const c of ['w','b'])for(let i=0;i<64;i++){const sq=sqName(i),n=viControl(x.G,c,sq).length;if(n<=5&&n!==viControl(S,c,sq).length&&i>=16&&i<48)L.push([c,sq])}
  if(!L.length)return null;const [c,sq]=L[viRand(L.length)],A=viControl(x.G,c,sq);
  return {q:(c==='w'?tx('Combien de pièces et de pions blancs contrôlent {sq} ?',{sq:`<b>${sq}</b>`}):tx('Combien de pièces et de pions noirs contrôlent {sq} ?',{sq:`<b>${sq}</b>`})),
   v:String(A.length),zone:[sq,...A],opts:[0,1,2,3,4,5].map(n=>[String(n),String(n)]),
   why:A.length?tx('{sq} est contrôlée depuis : {l}.',{sq,l:A.join(', ')}):tx('Aucune pièce de ce camp ne contrôle {sq}.',{sq})}},
 echec(x){const on=x.G.in_check();if(!on&&Math.random()>.15)return null;const w=x.G.turn()==='w';
  return {q:w?tx('Le roi blanc est-il en échec ?'):tx('Le roi noir est-il en échec ?'),v:on?'1':'0',zone:viPieces(x.G).filter(p=>p.k===(w?'wk':'bk')).map(p=>p.sq),opts:[['1',tx('Oui')],['0',tx('Non')]],
   why:on?tx('Oui, le roi est en échec.'):tx('Non, le roi n\'est pas en échec.')}}};
const viAsk=x=>{if(x.G.in_check()&&Math.random()<.5)return VI_ASK.echec(x);
 for(const k of shuffle(Object.keys(VI_ASK))){const q=VI_ASK[k](x);if(q)return q}return VI_ASK.piece(x)};

/* ----- 1. l'échiquier ----- */
const viKnight=(a,b)=>{const prev={[a]:null},Q=[a];   // plus court trajet
 while(Q.length){const s=Q.shift();if(s===b)break;const f=viIdx(s)&7,r=viIdx(s)>>3;
  STEPS.n.forEach(([x,y])=>{const F=f+x,R=r+y;if(F<0||F>7||R<0||R>7)return;const t=sqName(R*8+F);if(!(t in prev)){prev[t]=s;Q.push(t)}})}
 const path=[];for(let s=b;s;s=prev[s])path.unshift(s);return path};
const viDark=s=>((viIdx(s)&7)+(viIdx(s)>>3))%2===0;   // a1 est foncée
function viBoardAsk(d){const kind=viRand(d+1),sq=()=>sqName(viRand(64)),a=sq(),yn=[['1',tx('Oui')],['0',tx('Non')]];
 if(kind===0)return {q:tx('De quelle couleur est la case {sq} ?',{sq:`<b>${a}</b>`}),v:viDark(a)?'n':'b',zone:[a],opts:[['b',tx('Claire')],['n',tx('Foncée')]],why:viDark(a)?tx('{sq} est une case foncée.',{sq:a}):tx('{sq} est une case claire.',{sq:a})};
 const F=s=>viIdx(s)&7,R=s=>viIdx(s)>>3;let b=sq();
 if(kind===1){const same=(x,y)=>Math.abs(F(x)-F(y))===Math.abs(R(x)-R(y)),want=Math.random()<.5;
  // les deux réponses aussi fréquentes ; une paire fausse a quand même deux cases de même couleur
  while(b===a||same(a,b)!==want||viDark(a)!==viDark(b))b=sq();
  return {q:tx('Les cases {a} et {b} sont-elles sur la même diagonale ?',{a:`<b>${a}</b>`,b:`<b>${b}</b>`}),v:want?'1':'0',zone:[a,b],opts:yn,why:want?tx('Oui : un fou va de {a} à {b} en un coup.',{a,b}):tx('Non : un fou ne va pas de {a} à {b} en un coup.',{a,b})}}
 while(b===a)b=sq();const p=viKnight(a,b);
 return {q:tx('En combien de coups, au minimum, un cavalier va-t-il de {a} à {b} ?',{a:`<b>${a}</b>`,b:`<b>${b}</b>`}),v:String(p.length-1),zone:p,opts:[1,2,3,4,5,6].map(n=>[String(n),String(n)]),why:tx('Un trajet : {l}.',{l:p.join(' → ')})}}

/* ----- déroulement ----- */
// Phases : 'voir' (position montrée, compte à rebours), 'jouer' (réponse attendue), 'fini' (correction)
function viNext(){const ex=viRec().ex in VI_EX?viRec().ex:'ech',d=viDiff(ex);if(viCur)clearTimeout(viCur.timer);
 const c=viCur={ex,d,phase:'jouer',view:0,put:{},tool:'wk',left:0};$('viFeedback').className='feedback';$('viFeedback').innerHTML='';
 if(ex==='ech')c.ask=viBoardAsk(d);
 else if(ex==='mem'){const n=VI_MEM[d];let x=null;
  for(let t=0;t<12;t++){const y=viGame(n>=24?6:12,0,false)||viGame(0,0,false);if(y&&(!x||viPieces(y.G).length>viPieces(x.G).length))x=y;if(x&&n<32&&viPieces(x.G).length>=n)break}
  if(x){const P=viPieces(x.G),K=P.filter(p=>p.k[1]==='k'),O=shuffle(P.filter(p=>p.k[1]!=='k'));c.goal=Object.fromEntries([...K,...O].slice(0,n).map(p=>[p.sq,p.k]));
   c.left=viMemSec(n);c.phase='voir'}else c.none=true}
 else{const [fade,len]=ex==='suivi'?['',VI_SUIVI[d]]:VI_FADE[d],x=fade==='coups'?viGame(0,len,true)||viGame(0,len,true):viSource(len,fade==='vide'?16:0);
  if(x){Object.assign(c,x,{fade});c.ask=viAsk(x);if(fade&&fade!=='coups'){c.phase='voir';c.left=VI_FADE_SEC}}else c.none=true}
 viDraw();if(c.phase==='voir')viTick(c)}
function viTick(c){c.timer=setTimeout(()=>{if(viCur!==c||c.phase!=='voir')return;if(--c.left<=0)return viHide();$('viTimer').textContent=tx('{n} s',{n:c.left});viTick(c)},1000)}
function viHide(){const c=viCur;if(c?.phase!=='voir')return;clearTimeout(c.timer);c.phase='jouer';viDraw()}
const viShow=o=>({get:s=>o[s]?{color:o[s][0],type:o[s][1]}:null});   // {case: 'wk'} en échiquier affichable

function viDraw(){const c=viCur,done=c.phase==='fini',see=c.phase==='voir',E=VI_EX[c.ex];
 $('viGoal').textContent=E.but;$('viTimer').textContent=see?tx('{n} s',{n:c.left}):'';
 $('viHide').hidden=!see;$('viCheck').hidden=c.ex!=='mem'||c.phase!=='jouer';$('viNextBtn').textContent=done?tx('Question suivante →'):tx('Passer');
 $('viNav').hidden=!done||c.ex==='ech';$('viLine').hidden=!c.line||see;
 viStats();
 if(c.none){$('viBoard').innerHTML='';$('viTitle').textContent=tx('Aucune partie disponible pour cet exercice.');$('viAns').innerHTML='';return}
 if(c.line){let n=+c.start.split(' ')[5],w=c.start.split(' ')[1]==='w';   // sans « + » ni « # » : ils donneraient la réponse
  $('viLine').textContent=c.line.map((m,i)=>{const s=(w?n+'.':i===0?n+'...':'')+m.san.replace(/[+#]/g,'');if(!w)n++;w=!w;return s}).join(' ')}
 if(c.ex==='ech'){$('viTitle').innerHTML=c.ask.q;$('viBoard').innerHTML=done?boardHTML(VI_EMPTY,false,{zone:c.ask.zone}):''}
 else if(c.ex==='mem'){const bad=done?viWrong(c):[];
  $('viTitle').textContent=see?tx('Mémorise cette position'):done?(c.view?tx('La vraie position'):tx('Ta réponse')):tx('Reconstruis la position');
  $('viBoard').innerHTML=boardHTML(viShow(see||done&&c.view?c.goal:c.put),false,{zone:bad})}
 else{$('viTitle').innerHTML=see?tx('Mémorise cette position'):c.ask.q;
  let G=new Chess(c.start),marks={};
  if(done){const l=c.line[c.view-1];c.line.slice(0,c.view).forEach(m=>G.move(m.san));marks={last:l?[l.from,l.to]:null,zone:c.view===c.line.length?c.ask.zone:[]}}
  else if(!see&&c.fade)G=c.fade==='pions'?viShow(Object.fromEntries(viPieces(G).map(p=>[p.sq,p.k[0]+'p']))):VI_EMPTY;
  $('viBoard').innerHTML=boardHTML(G,false,marks)}
 $('viBack').disabled=c.view===0;$('viFwd').disabled=c.view>=(c.line?c.line.length:1);
 $('viAns').innerHTML=c.phase!=='jouer'?'':c.ex==='mem'
  ?['wk','wq','wr','wb','wn','wp','bk','bq','br','bb','bn','bp',''].map(k=>`<button data-tool="${k}" aria-label="${k?VI_NOM[k]:tx('Gomme')}" class="vipc${c.tool===k?' cta':''}">${k?viIcon(k):`<small>${tx('Gomme')}</small>`}</button>`).join('')
  :(c.ask.opts||[]).map(([v,l])=>`<button data-v="${v}"${c.ask.opts.length>10?` class="vipc" aria-label="${v?VI_NOM[v]:tx('case vide')}"`:''}>${l}</button>`).join('')}

function viFinish(ok,html){const c=viCur,r=viRec();c.phase='fini';c.view=c.line?c.line.length:1;
 r.h=[...r.h,[Date.now(),c.ex,c.d,ok?1:0]].slice(-VI_HISTORY);r.t=Date.now();
 // série en cours à cette difficulté
 const S=[];for(const x of r.h.filter(x=>x[1]===c.ex).reverse()){if(x[2]!==c.d)break;S.push(x[3])}
 const all=(n,v)=>S.length>=n&&S.slice(0,n).every(x=>x===v);let msg='';
 if(all(VI_UP,1)&&c.d<VI_EX[c.ex].diff.length-1){r.d[c.ex]=c.d+1;msg=tx('Plus difficile maintenant : {d}.',{d:VI_EX[c.ex].diff[c.d+1]})}
 else if(all(VI_DOWN,0)&&c.d>0){r.d[c.ex]=c.d-1;msg=tx('On redescend d\'un cran : {d}.',{d:VI_EX[c.ex].diff[c.d-1]})}
 srs.visu=r;saveSrs();logAct('visu');viSelects();
 $('viFeedback').className='feedback '+(ok?'ok':'ko');$('viFeedback').innerHTML=`<b>${ok?tx('Juste.'):tx('Non.')}</b> ${html}${c.line?' '+tx('Parcours la suite avec ◀/▶.'):''}${msg?`<br>${msg}`:''}`;viDraw()}
function viAnswer(v){const c=viCur;if(c?.phase!=='jouer'||!c.ask)return;
 viFinish(v===c.ask.v,(v!==c.ask.v&&c.ask.click?tx('Tu as cliqué sur {sq}.',{sq:v})+' ':'')+c.ask.why)}
const viWrong=c=>[...new Set([...Object.keys(c.goal),...Object.keys(c.put)])].filter(s=>c.goal[s]!==c.put[s]);
function viCheck(){const c=viCur;if(c?.ex!=='mem'||c.phase!=='jouer')return;const n=Object.keys(c.goal).length,bad=viWrong(c),good=Object.keys(c.goal).filter(s=>c.goal[s]===c.put[s]).length;
 const tol=n>=24?2:n>=14?1:0,extra=bad.filter(s=>!c.goal[s]).length;   // une pièce de travers est tolérée dans les grandes positions
 viFinish(n-good<=tol&&extra<=tol,tx('{k} pièces bien placées sur {n}.',{k:good,n})+(bad.length?' '+tx('Cases à revoir : {l}. ◀ montre ta réponse, ▶ la vraie position.',{l:bad.sort().join(', ')}):''))}

function viStats(){const H=viRec().h.filter(x=>x[1]===viCur.ex).slice(-VI_RECENT),ok=H.filter(x=>x[3]).length;
 $('viStats').textContent=H.length?tx('{ok}/{n} justes récemment',{ok,n:H.length}):''}
function viSelects(){const r=viRec();$('viEx').value=r.ex;$('viDiff').innerHTML=VI_EX[r.ex].diff.map((l,i)=>`<option value="${i}">${l}</option>`).join('');$('viDiff').value=String(viDiff(r.ex))}
$('viEx').innerHTML=Object.entries(VI_EX).map(([k,e])=>`<option value="${k}">${e.nom}</option>`).join('');
$('viEx').addEventListener('change',e=>{const r=viRec();r.ex=e.target.value;r.t=Date.now();saveSrs();viSelects();viNext()});
$('viDiff').addEventListener('change',e=>{const r=viRec();r.d[r.ex]=+e.target.value;r.t=Date.now();saveSrs();viNext()});
$('viAns').addEventListener('click',e=>{const t=e.target.closest('[data-tool]'),v=e.target.closest('[data-v]');
 if(t){viCur.tool=t.dataset.tool;viDraw()}else if(v)viAnswer(v.dataset.v)});
$('viBoard').addEventListener('click',e=>{const s=e.target.closest('.sq')?.dataset.sq,c=viCur;if(!s||c?.phase!=='jouer')return;
 if(c.ex==='mem'){if(!c.tool||c.put[s]===c.tool)delete c.put[s];else c.put[s]=c.tool;viDraw()}else if(c.ask?.click)viAnswer(s)});
$('viHide').onclick=viHide;$('viCheck').onclick=viCheck;$('viNextBtn').onclick=viNext;
$('viBack').onclick=()=>{if(viCur.view>0){viCur.view--;viDraw()}};
$('viFwd').onclick=()=>{const c=viCur;if(c.view<(c.line?c.line.length:1)){c.view++;viDraw()}};
MODE_OPEN.visu=()=>{if(!viCur&&typeof Chess!=='undefined'){viSelects();viNext()}};
