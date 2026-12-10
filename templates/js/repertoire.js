/* ---------- répertoire d'ouvertures ---------- */
// Arbre des premiers coups de tes parties (g.coups), et évaluation Stockfish des positions où tu as le trait
// (D.repertoire : {coups qui y mènent: {b: meilleur coup, w: chances de gain, m: {coup joué: chances après}}}).
let repPath=[],repRedo=[],repColor='Blancs',repCardsCache=null;   // repRedo : coups annulés par ◀, rejoués par ▶
const myTurn=(ply,color)=>ply%2===(color==='Blancs'?0:1);
const moveLabel=(ply,san)=>`${Math.floor(ply/2)+1}${ply%2?'...':'.'}${san}`;

function renderRepertoire(G){if(rp)return rpDraw();
 $('repExplore').hidden=false;$('repGame').hidden=true;$('repEval').hidden=true;$('repPlay').hidden=false;$('repBoard').classList.remove('playing');
 $('repFb').hidden=!repNote;$('repFb').className='feedback';$('repFb').innerHTML=repNote;
 const games=G.filter(g=>g.couleur===repColor&&g.coups),key=repPath.join(' '),ply=repPath.length;
 const here=games.filter(g=>{const m=g.coups.split(' ');return repPath.every((s,i)=>m[i]===s)});
 const next={};here.forEach(g=>{const s=g.coups.split(' ')[ply];if(s)(next[s]??=[]).push(g)});
 const sf=D.repertoire?.[key],mine=myTurn(ply,repColor);
 const board=new Chess();repPath.forEach(s=>board.move(s,{sloppy:true}));
 $('repBoard').innerHTML=boardHTML(board,repColor==='Noirs',{last:(()=>{const h=board.history({verbose:true}).pop();return h?[h.from,h.to]:[]})()});
 $('repPath').innerHTML=[`<a href="#" data-i="0">${tx('Début')}</a>`,...repPath.map((s,i)=>`<a href="#" data-i="${i+1}">${esc(moveLabel(i,s))}</a>`)].join(' › ');
 $('repBack').disabled=$('repStart').disabled=!repPath.length;$('repFwd').disabled=!repRedo.length;
 const sc=score(here);
 $('repInfo').innerHTML=here.length?tx('{n} parties dans cette position · ton score : <b>{s}</b> ({v})',{n:here.length,s:fmt(sc.s)+PC,v:vnd(sc)})
  +(mine?(sf?tx(' · Stockfish conseille <b>{m}</b>',{m:esc(sf.b)}):''):tx(' · c\'est à ton adversaire de jouer')):tx('Aucune partie dans cette position avec les filtres actuels.');
 const rows=Object.entries(next).sort((a,b)=>b[1].length-a[1].length).map(([san,l])=>{const s=score(l);
  let note='';
  if(mine&&sf){const after=sf.m[san];
   if(bare(san)===bare(sf.b))note=`<span class="win">${tx('✓ meilleur coup')}</span>`;
   else if(after!=null&&sf.w-after>=T.imp)note=sf.w-after>=T.err?tx('<span class="loss">⚠ erreur</span> · Stockfish préfère <b>{m}</b>',{m:esc(sf.b)}):tx('<span class="loss">⚠ imprécision</span> · Stockfish préfère <b>{m}</b>',{m:esc(sf.b)});
   else if(after!=null)note=`<span class="muted">${tx('bon coup')}</span>`;}
  return `<tr data-san="${esc(san)}" class="clickable"><td><b>${esc(moveLabel(ply,san))}</b></td><td class="num">${l.length}</td><td class="num">${fmt(pct(l.length,here.length),0)}${PC}</td>
   <td class="num"><span class="bar" style="width:${Math.round(s.s*.5)}px"></span>${fmt(s.s)}${PC}</td><td>${note}</td></tr>`}).join('');
 $('repMoves').innerHTML=rows||`<tr><td colspan="5" class="empty">${here.length?tx('Fin des coups enregistrés pour cette ligne.'):'—'}</td></tr>`;
 $('repHead').innerHTML=`<th>${mine?tx('Ton coup'):tx('Coup adverse')}</th><th class="num">${tx('Parties')}</th><th class="num">${tx('Fréquence')}</th><th class="num">${tx('Ton score')}</th><th>Stockfish</th>`}

const repGo=()=>renderRepertoire(baseFilter(false));
const repCut=n=>{repNote='';repRedo=[...repRedo,...repPath.slice(n).reverse()];repPath=repPath.slice(0,n);repGo()};   // revenir au coup n
$('repMoves').addEventListener('click',e=>{const tr=e.target.closest('tr[data-san]');if(!tr)return;const san=tr.dataset.san;
 if(repRedo[repRedo.length-1]===san)repRedo.pop();else repRedo=[];repNote='';repPath.push(san);repGo()});
$('repPath').addEventListener('click',e=>{const a=e.target.closest('a[data-i]');if(!a)return;e.preventDefault();repCut(+a.dataset.i)});
$('repBack').addEventListener('click',()=>rp?rpBack():repPath.length&&repCut(repPath.length-1));
$('repStart').addEventListener('click',()=>rp?rpHome():repCut(0));
$('repFwd').addEventListener('click',()=>{if(rp)return rpFwd();if(repRedo.length){repNote='';repPath.push(repRedo.pop());repGo()}});
// Les options de dashboard.html n'ont pas de value : leur texte (traduit au démarrage) ne doit pas devenir la couleur choisie

$('repColor').addEventListener('change',e=>{repColor=e.target.value;repPath=[];repRedo=[];rp=null;repNote='';repGo()});

/* Partie contre Stockfish depuis la position de l'explorateur : au niveau choisi (le même que « Jouer la suite »), chacun de
   tes coups jugé, bilan à l'arrêt. « Jouer l'adversaire » : tu joues les coups adverses et Stockfish, à pleine force, joue ta
   couleur (sa réponse en flèche) : pour voir comment punir les coups adverses. ◀ reprend ton coup, ▶ le rejoue, ⏮ revient
   au départ. rp.win : tes chances de gain (camp que tu joues), rp.base : coups de l'explorateur avant la partie. */
let rp=null,repNote='';   // repNote : bilan de la dernière partie, affiché sous l'échiquier jusqu'au prochain déplacement
const rpHuman=()=>rp.swap?OTHER[rp.color]:rp.color;
$('repLevel').innerHTML=$('tLevel').innerHTML;$('repLevel').value=$('tLevel').value;
$('repLevel').addEventListener('change',e=>{$('tLevel').value=e.target.value;try{localStorage.setItem('chess-up:niveau',e.target.value)}catch(err){}if(rp)rpDraw()});
$('tLevel').addEventListener('change',e=>{$('repLevel').value=e.target.value});
function rpStart(){const G=new Chess();repPath.forEach(s=>G.move(s,{sloppy:true}));
 rp={G,base:repPath.length,color:repColor==='Noirs'?'b':'w',swap:false,pre:{},log:{},win:null,judge:null,busy:false,gen:0,sel:null,redo:[],eh:null,arrow:null,msg:'',ko:false};
 repNote='';rpNext()}
// après un changement de position : Stockfish joue si c'est à lui, sinon il analyse la position pour toi
function rpNext(){const G=rp.G;if(!G.game_over()&&G.turn()!==rpHuman())return rpEngine(null);rpEval();rpDraw()}
function rpEval(){const po=rp,G=po.G,fen=G.fen();
 if(G.game_over()){po.win=G.in_checkmate()?(G.turn()===rpHuman()?0:100):50;return}
 preEval(po.pre,fen).then(p=>{if(!p||rp!==po||po.G.fen()!==fen)return;po.win=winPct(p.score);rpDraw()})}
function rpJudge(po,ctx,after){return ctx?ctx.pre.then(p=>{if(p&&rp===po){po.judge=judgeMove(p,ctx.fen,ctx.mv,after);po.log[ctx.n]=po.judge}}):Promise.resolve()}
function rpEngine(ctx){const po=rp,gen=po.gen,G=po.G;po.judge=null;po.busy=true;
 if(G.game_over())return rpJudge(po,ctx,terminalScore(G)).then(()=>{if(rp!==po||po.gen!==gen)return;po.busy=false;rpEval();rpDraw()});
 rpDraw();
 engineReply(G.fen(),po.swap?null:levelOf($('repLevel'))).then(async r=>{if(rp!==po||po.gen!==gen)return;
  await rpJudge(po,ctx,r.after);if(rp!==po||po.gen!==gen)return;
  const mv=G.move({from:r.from,to:r.to,promotion:r.promotion||'q'});po.busy=false;
  po.arrow=po.swap&&mv?{fen:G.fen(),from:mv.from,to:mv.to}:null;
  po.msg=po.swap&&mv?tx('Avec ta couleur, Stockfish à pleine force répond {m} (flèche).',{m:`<b>${esc(mv.san)}</b>`}):'';
  rpNext()})
 .catch(()=>{if(rp!==po)return;po.busy=false;po.ko=true;po.msg=tx('Stockfish n\'a pas pu démarrer (connexion internet nécessaire).');rpDraw()})}
function rpReset(){Object.assign(rp,{busy:false,sel:null,eh:null,arrow:null,msg:'',ko:false,judge:null});rp.gen++}
function rpBack(){const po=rp,G=po.G;if(G.history().length<=po.base)return;rpReset();
 const undone=[];while(G.history().length>po.base){undone.push(G.undo());if(G.turn()===rpHuman())break}
 if(G.turn()!==rpHuman()&&undone.length)G.move(undone.pop());   // pas de position plus ancienne où c'est à toi
 po.redo.push(...undone);rpEval();rpDraw()}
function rpFwd(){const po=rp,G=po.G;if(!po.redo.length)return;rpReset();
 do G.move(po.redo.pop());while(po.redo.length&&G.turn()!==rpHuman());
 rpNext()}
function rpHome(){const po=rp,G=po.G;if(G.history().length<=po.base)return;rpReset();while(G.history().length>po.base)G.undo();po.redo=[];rpNext()}
function rpDraw(){const po=rp,G=po.G,hum=rpHuman(),over=G.game_over(),mine=!po.busy&&!over&&G.turn()===hum,fen=G.fen();
 $('repExplore').hidden=true;$('repGame').hidden=false;$('repPlay').hidden=true;$('repBoard').classList.add('playing');
 const arrow=po.eh?.to&&po.eh.fen===fen?[po.eh.from,po.eh.to]:po.arrow?.fen===fen?[po.arrow.from,po.arrow.to]:null,l=G.history({verbose:true}).pop();
 $('repBoard').innerHTML=boardHTML(G,hum==='b',{last:l?[l.from,l.to]:[],sel:po.sel,arrow,targets:mine&&po.sel?G.moves({square:po.sel,verbose:true}):[]});
 $('repEval').hidden=po.win==null;if(po.win!=null)evalBar($('repEval'),po.win,hum);
 const n=G.history().length;$('repBack').disabled=$('repStart').disabled=n<=po.base;$('repFwd').disabled=!po.redo.length;
 const elo=levelOf($('repLevel'));$('repLevel').parentElement.hidden=po.swap;
 $('repGameSub').textContent=po.swap?tx('Tu joues les coups de l\'adversaire ; Stockfish, à pleine force, joue ta couleur.')
  :elo?tx('Stockfish joue au niveau ≈ {e} Elo. Chacun de tes coups est jugé.',{e:elo}):tx('Stockfish joue à pleine force. Chacun de tes coups est jugé.');
 $('repGamePath').innerHTML=G.history().map((s,i)=>i<po.base?esc(moveLabel(i,s)):`<b>${esc(moveLabel(i,s))}</b>`).join(' ');
 $('repHint').disabled=!mine||po.eh?.fen===fen;$('repSwap').textContent=po.swap?tx('Rejouer ma couleur'):tx('Jouer l\'adversaire');
 const end=G.in_checkmate()?(G.turn()===hum?tx('Échec et mat : Stockfish a gagné.'):`<b>${tx('Échec et mat, tu as gagné !')}</b>`):over?tx('Partie nulle.'):'';
 const state=end||(po.busy?tx('Stockfish réfléchit…'):mine?(po.swap?tx('À toi de jouer les coups de l\'adversaire.'):tx('À toi de jouer.')):'');
 const fb=[po.judge&&judgeHTML(po.judge),po.msg,state].filter(Boolean).join(' ')+(over?judgeRecap(po.log,G.history()):'');
 $('repFb').hidden=!fb;$('repFb').className='feedback'+(po.ko||po.judge?.bad?' ko':'');$('repFb').innerHTML=fb}
$('repPlay').onclick=rpStart;
$('repBoard').addEventListener('click',e=>{const el=e.target.closest('.sq'),po=rp;if(!el||!po||po.busy||po.G.game_over()||po.G.turn()!==rpHuman())return;
 const sq=el.dataset.sq,G=po.G;
 if(po.sel&&G.moves({square:po.sel,verbose:true}).some(x=>x.to===sq)){const fen=G.fen(),pre=preEval(po.pre,fen),mv=G.move({from:po.sel,to:sq,promotion:'q'});
  po.sel=null;po.redo=[];po.eh=po.arrow=null;po.msg='';return rpEngine({pre,fen,mv,n:G.history().length})}
 const p=G.get(sq);po.sel=p&&p.color===G.turn()&&po.sel!==sq?sq:null;rpDraw()});
$('repHint').onclick=()=>{const po=rp,fen=po?.G.fen();if(!po||po.busy||po.G.game_over()||po.G.turn()!==rpHuman()||po.eh?.fen===fen)return;
 po.eh={fen};po.msg=tx('Stockfish cherche le meilleur coup…');rpDraw();
 engineHint(fen).then(h=>{if(rp!==po||po.G.fen()!==fen)return;po.eh=h&&{fen,...h};po.msg=h?tx('Indice : {h}',{h:h.text}):tx('Aucun coup possible.');rpDraw()})
 .catch(()=>{if(rp!==po)return;po.eh=null;po.ko=true;po.msg=tx('Stockfish n\'a pas pu démarrer (connexion internet nécessaire).');rpDraw()})};
$('repSwap').onclick=()=>{const po=rp;if(!po)return;rpReset();po.swap=!po.swap;po.redo=[];if(po.win!=null)po.win=100-po.win;rpNext()};
$('repStop').onclick=()=>{const po=rp;if(!po)return;rp=null;repNote=tx('Partie arrêtée.')+judgeRecap(po.log,po.G.history());repGo()};

// Positions de ton répertoire où ton coup habituel est imprécis : un thème d'entraînement à part
function repertoireCards(){if(repCardsCache)return repCardsCache;
 const counts={},last={};   // coups joués par position où tu as le trait, et partie la plus récente qui y passe
 D.games.forEach(g=>{if(!g.coups)return;const m=g.coups.split(' ');
  for(let ply=0;ply<m.length;ply++)if(myTurn(ply,g.couleur)){const k=m.slice(0,ply).join(' '),o=counts[k]??={};o[m[ply]]=(o[m[ply]]||0)+1;last[k]=g.i}});
 repCardsCache=Object.entries(D.repertoire||{}).flatMap(([k,sf])=>{const c=counts[k];if(!c||!sf.b)return [];
  const [usual,n]=Object.entries(c).sort((a,b)=>b[1]-a[1])[0],after=sf.m[usual];
  if(n<2||after==null||sf.w-after<T.imp||bare(usual)===bare(sf.b))return [];
  const board=new Chess(),moves=k?k.split(' '):[];if(!moves.every(s=>board.move(s,{sloppy:true})))return [];
  const ply=moves.length,alts=Object.entries(sf.m).filter(([s,w])=>bare(s)!==bare(sf.b)&&sf.w-w<T.imp).map(([s])=>s);
  return [{id:'rep:'+k,rep:true,fen:board.fen(),best:sf.b,san:usual,count:n,wb:sf.w,wa:after,alts,ph:'ouverture',ply,n:`${Math.floor(ply/2)+1}${ply%2?'...':'.'}`,g:last[k]}]});
 return repCardsCache}
