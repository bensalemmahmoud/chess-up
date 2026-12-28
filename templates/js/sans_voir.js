/* ---------- partie à l'aveugle : jouer contre Stockfish sans voir les pièces ---------- */
// Depuis le début, une de ses erreurs, une partie de joueur fort, une position collée (FEN ou coups), ou la position affichée
// dans « Trouver le coup » (paFrom). Une position de départ se mémorise d'abord, puis les pièces disparaissent selon l'aide
// choisie (PA_AIDES). Coups écrits ou joués en touchant deux cases. Rien n'est jugé pendant la partie (ce serait une aide) :
// le bilan vient à la fin, avec la partie à rejouer et la possibilité de repartir à l'aveugle de n'importe quelle position.
// Coup impossible : compté, expliqué seulement au deuxième de suite. « Tenu » = coups joués avant la première aide (coup
// impossible, coup d'œil ou coup repris). srs.sansvoir = {t, h:[[date, départ, aide, coups, impossibles, coups d'œil, résultat, tenu, coups repris]…],
// cur : partie en cours, reprise plus tard ou sur un autre appareil (null sinon)}.
const PA_PEEK_SEC=5,PA_HISTORY=200,PA_MAX_EVAL=150;
const PA_AIDES={jetons:tx('Pièces en jetons (couleur seulement)'),pions:tx('Pions seulement'),vide:tx('Échiquier vide')};
let paCur=null;

const paRec=()=>srs.sansvoir||(srs.sansvoir={t:0,h:[],cur:null});
const paSay=(cls,html)=>{$('paFeedback').className='feedback '+cls;$('paFeedback').innerHTML=html};
const paOwn=c=>c.G.history({verbose:true}).filter(m=>m.color===c.color).length;
function paSave(c){const r=paRec();r.cur=c.over?null:{fen:c.fen,moves:c.G.history(),color:c.color,src:c.src,aide:c.aide,elo:c.elo,bad:c.bad,peeks:c.peeks,backs:c.backs,slip:c.slip,log:c.log};
 r.t=Date.now();saveSrs()}

/* ----- positions de départ ----- */
const paOther=fen=>{const p=fen.split(' ');p[1]=p[1]==='w'?'b':'w';p[3]='-';return p.join(' ')};
// Position collée : FEN, ou coups depuis le début. {fen} ou {err}
function paParse(text){text=text.trim();let fen;
 if(text.includes('/')){fen=text.split(/\s+/);fen=[...fen,...['w','-','-','0','1'].slice(fen.length-1)].join(' ');
  const kings=fen.split(' ')[0].replace(/[^kK]/g,'').split('').sort().join('');
  if(kings!=='Kk'||!new Chess().validate_fen(fen).valid||new Chess(paOther(fen)).in_check())return {err:tx('Cette position n\'est pas valide.')}}
 else{const r=paRead(text,new Chess().fen());if(!r.n)return {err:tx('Colle une position (FEN) ou une suite de coups.')};
  if(r.err)return {err:r.err};if(r.bad)return {err:tx('{m} est impossible : {why}.',{m:`<b>${esc(r.bad.raw)}</b>`,why:r.bad.why})};
  fen=vaPlay(new Chess().fen(),r.moves).fen()}
 return new Chess(fen).game_over()?{err:tx('La partie est déjà finie dans cette position.')}:{fen}}
// Lecture en notation française ou anglaise ; sans lettre qui tranche, la langue de la page puis l'autre
function paRead(text,fen){const known=vaNotation(text),map=known||(LANG==='fr'?VA_FR:VA_EN),r=vaRead(text,fen,map);
 if(known||!r.bad&&!r.err)return r;const o=vaRead(text,fen,map===VA_FR?VA_EN:VA_FR);return o.moves.length>r.moves.length?o:r}
function paStrong(){for(let t=0;t<200;t++){const p=PARTIES[viRand(PARTIES.length)],moves=p.m.split(' '),q=DV_START+viRand(Math.max(1,moves.length-DV_START-10));
  if(q>=moves.length||(q%2?'b':'w')!==p.c||Math.abs(p.e[q])>PA_MAX_EVAL)continue;
  const G=new Chess();for(let i=0;i<q;i++)dvUci(G,moves[i]);if(!G.game_over())return {fen:G.fen(),color:p.c}}
 return null}

/* ----- préparation ----- */
function paSetup(){paCur=null;$('paSetup').hidden=false;$('paPlay').hidden=true;const cur=paRec().cur;
 $('paResume').hidden=!cur;if(cur)$('paResume').textContent=txn(cur.moves.length,'Reprendre la partie en cours ({n} demi-coup)','Reprendre la partie en cours ({n} demi-coups)');
 $('paMsg').textContent='';paForm()}
function paForm(){const s=$('paSrc').value;$('paFenBox').hidden=s!=='fen';$('paColorBox').hidden=s!=='debut'&&s!=='fen';
 const h=paRec().h,aide=$('paAide').value,best=Math.max(0,...h.filter(x=>x[2]===aide).map(x=>x[7]));
 $('paStats').textContent=h.length?txn(h.length,'{n} partie jouée','{n} parties jouées')+' · '+txn(best,'record avec cette aide : {n} coup sans regarder ni se tromper','record avec cette aide : {n} coups sans regarder ni se tromper'):''}
function paStart(){const s=$('paSrc').value,side=$('paColor').value,color=side==='x'?'wb'[viRand(2)]:side;let fen=new Chess().fen(),col=color;
 if(s==='moi'){const L=vaCards();fen=L[viRand(L.length)].fen;col=fen.split(' ')[1]}
 else if(s==='fort'){const x=paStrong();if(!x){$('paMsg').textContent=tx('Aucune position trouvée : choisis un autre départ.');return}fen=x.fen;col=x.color}
 else if(s==='fen'){const x=paParse($('paFen').value);if(x.err){$('paMsg').innerHTML=x.err;return}fen=x.fen}
 paNew(fen,col,s)}
function paNew(fen,color,src){const old=paRec().cur;
 if(old&&old.moves.length>1){const c=paFromSaved(old);c.over=true;paLog(c,'A')}   // la partie abandonnée reste dans l'historique
 paCur={fen,G:new Chess(fen),color,src,aide:$('paAide').value,elo:levelOf($('paLevel')),bad:0,peeks:0,backs:0,gen:0,slip:null,log:{},pre:{},miss:0,sel:null,busy:false,peek:false,over:false,view:0,
  memo:src!=='debut'};
 paShow();if(paCur.memo)paSay('',tx('Mémorise la position : d\'abord les rois et leurs pions, puis les pièces. Prends ton temps, puis cache-la.'));else paTurn()}
const paFromSaved=s=>{const G=new Chess(s.fen);s.moves.forEach(m=>G.move(m));return {...s,backs:s.backs||0,gen:0,G,pre:{},miss:0,sel:null,busy:false,peek:false,over:false,view:0,memo:false}};
// Depuis un autre exercice : la position affichée, avec les derniers réglages choisis
function paFrom(fen,color){setMode('sansvoir');paNew(fen,color,'ex')}
function paShow(){$('paSetup').hidden=true;$('paPlay').hidden=false;$('paIn').value='';$('paMeta').textContent=(paCur.color==='w'?tx('Tu as les Blancs'):tx('Tu as les Noirs'))+' · '+PA_AIDES[paCur.aide]+' · '
  +(paCur.elo?tx('Stockfish ≈ {e} Elo',{e:paCur.elo}):tx('Stockfish à pleine force'));paDraw()}

/* ----- affichage ----- */
const paHide=(G,aide)=>aide==='vide'?VI_EMPTY:{get:sq=>{const p=G.get(sq);return !p?null:aide==='jetons'?{color:p.color,type:'p'}:p.type==='p'?p:null}};
function paLine(c){const p=c.fen.split(' ');let n=+p[5],w=p[1]==='w';
 return c.G.history().map((s,i)=>{const t=(w?n+'.':i?'':n+'...')+esc(s);if(!w)n++;w=!w;return t}).join(' ')}
function paDraw(){const c=paCur,flip=c.color==='b',h=c.G.history({verbose:true}),l=h[h.length-1],mine=!c.over&&!c.memo&&!c.busy&&c.G.turn()===c.color;
 if(c.over){const G=vaPlay(c.fen,h.slice(0,c.view)),m=h[c.view-1];$('paBoard').innerHTML=boardHTML(G,flip,{last:m?[m.from,m.to]:null});
  $('paAgain').hidden=G.game_over()}
 else{const see=c.memo||c.peek;$('paBoard').innerHTML=boardHTML(see?c.G:paHide(c.G,c.aide),flip,{sel:c.sel,last:l&&(see||c.aide==='jetons')?[l.from,l.to]:null});$('paAgain').hidden=true}
 $('paTitle').textContent=c.over?tx('Bilan de la partie'):c.memo?tx('Mémorise la position'):mine?tx('À toi de jouer'):tx('Stockfish réfléchit…');
 const last=!c.over&&l&&l.color!==c.color?l:null;$('paLast').hidden=!last;
 if(last){const p=c.G.fen().split(' ');$('paLast').innerHTML=tx('Stockfish joue {m}',{m:`<b>${(p[1]==='b'?p[5]+'.':(p[5]-1)+'...')+esc(last.san)}</b>`})}
 $('paNav').hidden=!c.over;$('paBack').disabled=c.view===0;$('paFwd').disabled=c.view>=h.length;
 $('paForm').hidden=c.over||c.memo;$('paGo').disabled=$('paPeek').disabled=!mine;$('paUndo').disabled=!paCanUndo(c);$('paPeek').textContent=c.peek?tx('Cacher'):tx('Coup d\'œil ({n} s)',{n:PA_PEEK_SEC});
 $('paHideBtn').hidden=!c.memo;$('paStop').hidden=c.over;$('paNew').hidden=!c.over;
 $('paMovesBox').hidden=!h.length;$('paMoves').innerHTML=paLine(c)}

/* ----- déroulement ----- */
function paFail(c){if(paCur!==c||c.over)return;c.busy=false;paSay('ko',tx('Stockfish n\'a pas pu démarrer (connexion internet nécessaire).'));paDraw()}
// À qui de jouer : ton tour (position analysée pendant que tu réfléchis), ou réponse de Stockfish
function paTurn(ctx){const c=paCur,gen=c.gen;c.sel=null;
 if(c.G.game_over())return paEnd();
 if(c.G.turn()===c.color){c.busy=false;void preEval(c.pre,c.G.fen());paSave(c);paSay('',tx('Écris ton coup, ou touche la case de départ puis la case d\'arrivée.'));return paDraw()}
 c.busy=true;paSay('',tx('Stockfish réfléchit…'));paDraw();
 engineReply(c.G.fen(),c.elo).then(async r=>{const p=ctx&&await ctx.pre;if(paCur!==c||c.over||c.gen!==gen)return;
  if(p)c.log[ctx.n]=judgeMove(p,ctx.fen,ctx.mv,r.after);
  c.G.move({from:r.from,to:r.to,promotion:r.promotion||'q'});paTurn()})
 .catch(()=>{if(c.gen!==gen)return;if(ctx&&paCur===c&&!c.over)c.G.undo();paFail(c)})}   // ton coup est repris : rejoue-le quand la connexion revient
function paPlayMove(mv){const c=paCur,fen=c.G.fen(),pre=preEval(c.pre,fen),m=c.G.move({from:mv.from,to:mv.to,promotion:mv.promotion||'q'}),n=c.G.history().length;
 c.miss=0;$('paIn').value='';
 if(!c.G.game_over())return paTurn({pre,fen,mv:m,n});
 const gen=c.gen;c.busy=true;paDraw();pre.then(p=>{if(paCur!==c||c.over||c.gen!==gen)return;if(p)c.log[n]=judgeMove(p,fen,m,terminalScore(c.G));paEnd()})}
// Reprendre ton dernier coup (et la réponse de Stockfish), même pendant qu'il réfléchit : gen annule sa réponse en cours
const paCanUndo=c=>!c.over&&!c.memo&&!c.peek&&paOwn(c)>0;
function paUndo(){const c=paCur;if(!c||!paCanUndo(c))return;let m;c.gen++;
 do m=c.G.undo();while(c.G.turn()!==c.color);
 const n=c.G.history().length;Object.keys(c.log).forEach(k=>{if(+k>n)delete c.log[k]});
 c.backs++;c.slip??=paOwn(c);c.miss=0;$('paIn').value='';paTurn();
 paSay('',tx('Tu as repris {m}. Remets la position d\'avant dans ta tête, puis rejoue.',{m:`<b>${esc(m.san)}</b>`}))}
function paIllegal(what,why){const c=paCur;c.bad++;c.miss++;c.slip??=paOwn(c);c.sel=null;paSave(c);
 paSay('ko',tx('{m} est impossible.',{m:`<b>${esc(what)}</b>`})+' '+(c.miss>1?tx('Raison : {why}.',{why}):tx('Repasse les derniers coups dans ta tête et cherche la pièce mal placée. Au prochain essai manqué, je te dis pourquoi.')));paDraw()}
const paReady=()=>{const c=paCur;return c&&!c.over&&!c.memo&&!c.busy&&!c.peek&&c.G.turn()===c.color};
function paWrite(){if(!paReady())return;const t=$('paIn').value,r=paRead(t,paCur.G.fen());
 if(!r.n)return;if(r.err)return paSay('ko',r.err);if(r.n>1)return paSay('ko',tx('Un seul coup à la fois.'));
 if(r.bad)return paIllegal(r.bad.raw,r.bad.why);paPlayMove(r.moves[0])}
function paClick(sq){if(!paReady())return;const c=paCur;
 if(!c.sel||c.sel===sq){c.sel=c.sel?null:sq;return paDraw()}
 const from=c.sel,p=c.G.get(from),mv=c.G.moves({verbose:true}).find(m=>m.from===from&&m.to===sq);
 if(mv)return paPlayMove({from,to:sq,promotion:'q'});
 paIllegal(from+'-'+sq,!p?tx('la case {sq} est vide',{sq:from}):p.color!==c.color?tx('la pièce en {sq} n\'est pas à toi',{sq:from}):vaWhyNot(c.G,{piece:p.type,to:sq,file:from[0],rank:from[1]}))}
function paPeek(){const c=paCur;if(c?.peek){c.peek=false;clearTimeout(c.timer);return paDraw()}
 if(!paReady())return;c.peek=true;c.peeks++;c.slip??=paOwn(c);c.sel=null;paSave(c);paDraw();
 c.timer=setTimeout(()=>{c.peek=false;if(paCur===c)paDraw()},PA_PEEK_SEC*1000)}

/* ----- fin et bilan ----- */
function paLog(c,res){const r=paRec(),n=paOwn(c);r.cur=null;r.t=Date.now();if(n)r.h=[...r.h,[r.t,c.src,c.aide,n,c.bad,c.peeks,res,c.slip??n,c.backs]].slice(-PA_HISTORY);saveSrs()}
function paEnd(){const c=paCur,G=c.G,mate=G.in_checkmate(),res=mate?(G.turn()===c.color?'D':'V'):G.game_over()?'N':'A',n=paOwn(c),held=c.slip??n;
 clearTimeout(c.timer);c.over=true;c.busy=c.peek=c.memo=false;c.view=G.history().length;paLog(c,res);if(n)logAct('sansvoir');
 const head={V:tx('Échec et mat, tu as gagné !'),D:tx('Échec et mat : Stockfish a gagné.'),N:tx('Partie nulle.'),A:tx('Partie arrêtée.')}[res];
 paSay(res==='V'?'ok':'',`<b>${head}</b> `+(n?txn(n,'{n} coup joué à l\'aveugle','{n} coups joués à l\'aveugle')+' · '+txn(c.bad,'{n} coup impossible','{n} coups impossibles')+' · '+txn(c.peeks,'{n} coup d\'œil','{n} coups d\'œil')+' · '+txn(c.backs,'{n} coup repris','{n} coups repris')+'. '
  +(held===n?tx('Tu as tenu toute la partie sans aide.'):txn(held,'Tu as tenu {n} coup avant la première aide.','Tu as tenu {n} coups avant la première aide.'))+judgeRecap(c.log,G.history())+' '+tx('Rejoue la partie avec ◀/▶.'):''));paDraw()}

/* ----- commandes ----- */
$('paAide').innerHTML=Object.entries(PA_AIDES).map(([k,l])=>`<option value="${k}">${l}</option>`).join('');
$('paLevel').innerHTML=LEVELS.map(([k,,l])=>`<option value="${k}">${esc(l)}</option>`).join('');
{let v='moi';try{v=localStorage.getItem('chess-up:niveau-aveugle')||v}catch(e){}if(LEVELS.some(l=>l[0]===v))$('paLevel').value=v}
$('paLevel').addEventListener('change',e=>{try{localStorage.setItem('chess-up:niveau-aveugle',e.target.value)}catch(err){}});
chessKeys($('paKeys'),()=>$('paIn'));$('paKeysBox').open=matchMedia('(pointer:coarse)').matches;
['paSrc','paAide'].forEach(id=>$(id).addEventListener('change',paForm));
$('paBegin').onclick=paStart;
$('paResume').onclick=()=>{const s=paRec().cur;if(!s)return paSetup();paCur=paFromSaved(s);paShow();paTurn()};
$('paHideBtn').onclick=()=>{const c=paCur;if(c?.memo){c.memo=false;paTurn()}};
$('paGo').onclick=paWrite;$('paIn').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();paWrite()}});
$('paBoard').addEventListener('click',e=>{const el=e.target.closest('.sq');if(el)paClick(el.dataset.sq)});
$('paPeek').onclick=paPeek;$('paUndo').onclick=paUndo;$('paStop').onclick=()=>{if(paCur&&!paCur.over)paEnd()};$('paNew').onclick=paSetup;
$('paBack').onclick=()=>{const c=paCur;if(c?.over&&c.view>0){c.view--;paDraw()}};
$('paFwd').onclick=()=>{const c=paCur;if(c?.over&&c.view<c.G.history().length){c.view++;paDraw()}};
// Repartir à l'aveugle de la position affichée dans le bilan
$('paAgain').onclick=()=>{const c=paCur;if(c?.over)paNew(vaPlay(c.fen,c.G.history({verbose:true}).slice(0,c.view)).fen(),c.color,'ex')};
MODE_OPEN.sansvoir=()=>{if(paCur)return;
 [...$('paSrc').options].forEach(o=>{o.hidden=o.disabled=o.value==='moi'&&!vaCards().length||o.value==='fort'&&!PARTIES.length});
 if(typeof Chess==='undefined'){$('paBegin').disabled=true;$('paMsg').textContent=tx('L\'échiquier n\'a pas pu être chargé : il faut une connexion internet.');return}paSetup()};
