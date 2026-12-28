/* ---------- écris ta variante : le calcul, corrigé coup par coup ---------- */
// L'échiquier montre une position où le joueur s'est trompé en partie, et ne bouge plus. Il note ses coups candidats, écrit
// sa variante (réponses adverses comprises, au moins VA_MIN de ses coups), éventuellement des variantes secondaires, puis
// évalue la position finale. Stockfish juge chaque coup et la première cause d'erreur est retenue (VA_CAUSES).
// srs « va:<position> » : {t, n, b, due, h:[[date, cause, demi-coups justes, demi-coups écrits, biais de l'évaluation (evalSkew)]…]}.
const VA_FIRST_MS=2500,VA_MS=1000,VA_MULTI=4,VA_HISTORY=10,VA_RECENT=40,VA_MIN_WIN=15;
// cause : [nom court, conseil]
const VA_CAUSES={
 candidat:[tx('Coup candidat oublié'),tx('Avant de calculer, passe en revue tous les échecs, toutes les prises et toutes les menaces, même ceux qui semblent absurdes.')],
 choix:[tx('Bon coup vu, mais écarté'),tx('Tes candidats sont bons : calcule chacun d\'eux jusqu\'au bout avant de comparer, au lieu de t\'arrêter au premier qui plaît.')],
 defense:[tx('Défense adverse sous-estimée'),tx('À chaque réponse adverse, cherche le coup qui te gêne le plus, pas celui que tu espères.')],
 suite:[tx('Coup faible plus loin dans la variante'),tx('Refais la recherche de coups candidats à chacun de tes coups, pas seulement au premier.')],
 vision:[tx('Position perdue de vue'),tx('Fais une pause tous les deux ou trois coups et repasse toutes les pièces en revue. Le mode « Visualisation » travaille exactement cela.')],
 arret:[tx('Calcul arrêté trop tôt'),tx('Ne t\'arrête pas tant qu\'il reste un échec ou une prise : évalue seulement une position calme.')],
 eval:[tx('Évaluation finale à côté'),tx('Au bout de la variante, compte le matériel, puis compare les rois et l\'activité des pièces. « Étudier la position » travaille ce jugement.')]};
let vaCur=null,vaQueue=[],vaField='vaLine';

/* ----- lecture de la notation : française ou anglaise, « x » et « + » facultatifs, e2e4 accepté ----- */
const VA_FR={R:'k',D:'q',T:'r',F:'b',C:'n'},VA_EN={K:'k',Q:'q',R:'r',B:'b',N:'n'};
const vaTokens=t=>t.replace(/…/g,'...').replace(/\{[^}]*\}/g,' ').replace(/\d+\s*\.(\s*\.\.)?/g,' ').split(/[\s,;]+/)
 .map(x=>x.replace(/[!?+#]+$/,'').replace(/e\.p\.$/,'')).filter(Boolean);
// Langue des lettres : D, T, F, C n'existent qu'en français, K, Q, B, N qu'en anglais ; R (roi ou « rook ») ne dit rien (null)
function vaNotation(text){const l=vaTokens(text).join(' ');return /(^|\s|=)[DTFC]/.test(l)?VA_FR:/(^|\s|=)[KQBN]/.test(l)?VA_EN:null}
function vaSpec(raw,map){
 if(/^[0Oo]-[0Oo](-[0Oo])?$/.test(raw))return {castle:raw.length>3?'q':'k'};
 const read=s=>{const m=s.match(/^([A-Z]?)([a-h]?)([1-8]?)[x:×-]?([a-h][1-8])(?:=?([A-Z]))?$/);
  if(!m||m[1]&&!map[m[1]]||m[5]&&!map[m[5]])return null;
  return {piece:m[1]?map[m[1]]:m[2]&&m[3]?null:'p',file:m[2],rank:m[3],to:m[4],promo:m[5]?map[m[5]]:'q'}};
 let s=read(raw);
 // « cf3 » : une pièce écrite en minuscule, quand un pion ne peut pas faire ce trajet
 if(!s||s.piece==='p'&&s.file&&Math.abs(s.file.charCodeAt(0)-s.to.charCodeAt(0))>1)s=read(raw[0].toUpperCase()+raw.slice(1))||s;
 return s}
const vaFits=(m,s)=>s.castle?m.flags.includes(s.castle):(!s.piece||m.piece===s.piece)&&m.to===s.to&&(!s.file||m.from[0]===s.file)&&(!s.rank||m.from[1]===s.rank)
 &&(!m.promotion||m.promotion===s.promo)&&(s.piece!=='p'||s.file||!m.captured);
// Pourquoi un coup est impossible dans la position imaginée
function vaWhyNot(G,s){const c=G.turn();if(s.castle)return tx('le roque n\'est pas possible à ce moment-là');
 const at=G.get(s.to);if(at&&at.color===c)return tx('la case {sq} est déjà occupée par une pièce du même camp',{sq:s.to});
 if(s.piece==='p'||!s.piece)return tx('aucun pion ne peut aller en {sq}',{sq:s.to});
 const B=boardOf(G),own=B.map((p,i)=>p&&p.color===c&&p.type===s.piece?i:-1).filter(i=>i>=0);
 if(!own.length)return tx('cette pièce n\'est plus sur l\'échiquier');
 if(own.some(i=>attacksFrom(B,i).map(sqName).includes(s.to)&&(!s.file||sqName(i)[0]===s.file)&&(!s.rank||sqName(i)[1]===s.rank)))return tx('le roi serait en échec');
 return tx('cette pièce est en {l} et ne peut pas aller en {sq}',{l:own.map(sqName).join(', '),sq:s.to})}
// Suite de coups depuis fen : {moves, bad:{i, raw, why} (coup impossible), err (illisible ou ambigu : à corriger avant de juger)}
function vaRead(text,fen,map){const G=new Chess(fen),toks=vaTokens(text),moves=[];
 for(const [i,raw] of toks.entries()){const s=vaSpec(raw,map);
  if(!s)return {moves,n:toks.length,err:tx('« {m} » n\'est pas lisible.',{m:esc(raw)})};
  const ok=G.moves({verbose:true}).filter(m=>vaFits(m,s));
  if(ok.length>1)return {moves,n:toks.length,err:tx('« {m} » est ambigu : précise la pièce qui joue (sa colonne ou sa rangée de départ).',{m:esc(raw)})};
  if(!ok.length)return {moves,n:toks.length,bad:{i,raw,why:vaWhyNot(G,s)}};
  moves.push(G.move({from:ok[0].from,to:ok[0].to,promotion:ok[0].promotion}))}
 return {moves,n:toks.length}}
// Variante secondaire : si elle commence par un numéro (« 14...Dh4 »), elle part de ce coup de la variante principale
function vaBranch(text,fen,main){const m=text.replace(/…/g,'...').match(/^\s*(\d+)\s*\.(\s*\.\.)?/),p=fen.split(' ');if(!m)return 0;
 const ply=(+m[1]-+p[5])*2+(m[2]?1:0)-(p[1]==='b'?1:0);return ply>=0&&ply<=main.length?ply:null}
const vaPlay=(fen,moves)=>{const G=new Chess(fen);moves.forEach(m=>G.move(m.san));return G};

/* ----- positions : les erreurs du joueur, d'abord celles à revoir ----- */
const vaId=m=>'va:'+cardId(m);
const vaCards=()=>typeof Chess==='undefined'?[]:[...D.moments,...otbMoments()].filter(m=>m.best&&m.wb>=VA_MIN_WIN);
function vaBuild(){const now=Date.now(),L=vaCards().map((m,i)=>({m,i,s:srs[vaId(m)]})).filter(x=>!x.s||x.s.due<=now);
 L.sort((a,b)=>(!a.s)-(!b.s)||(a.s?a.s.due-b.s.due:(b.m.g??1e9)-(a.m.g??1e9)||a.i-b.i));vaQueue=L.map(x=>x.m)}
function vaOpen(){const n=vaCards().length;$('vaBlock').hidden=!n;$('vaMissing').hidden=!!n;
 if(!n){$('vaMissing').textContent=tx('Aucune position à travailler : lance d\'abord l\'analyse Stockfish.');return}
 vaBuild();vaNext()}
function vaNext(){if(!vaQueue.length)vaQueue=shuffle(vaCards());   // tout est à jour : on reprend au hasard
 const m=vaQueue.shift(),color=m.fen.split(' ')[1],g=m.otb?null:D.games[m.g];
 vaCur={m,color,ev:null,busy:false,done:false,cache:{},play:null,view:0,lines:[]};
 ['vaCand','vaLine','vaAlt'].forEach(id=>$(id).value='');$('vaOut').innerHTML='';$('vaForm').hidden=false;$('vaWhy').hidden=true;
 $('vaMeta').textContent=g?tx('{d} · {cad} · contre {a} ({e}) · {ph}',{d:g.date,cad:g.cadence,a:g.adversaire,e:g.elo_adversaire,ph:tx(PHASE[m.ph])}):tx('Mes parties sur l\'échiquier');
 const n=m.fen.split(' ')[5];$('vaTitle').textContent=color==='w'?tx('Coup {n} · les Blancs jouent',{n}):tx('Coup {n} · les Noirs jouent',{n});
 vaSay('',tx('Calcule sans bouger les pièces, puis écris ce que tu vois.'));vaDraw();vaCount();vaStats()}
const vaSay=(cls,html)=>{$('vaFeedback').className='feedback '+cls;$('vaFeedback').innerHTML=html};
function vaDraw(){const c=vaCur,P=c.play||{fen:c.m.fen,moves:[]},G=vaPlay(P.fen,P.moves.slice(0,c.view)),l=P.moves[c.view-1];
 $('vaBoard').innerHTML=boardHTML(G,c.color==='b',{last:l?[l.from,l.to]:null});
 $('vaBack').disabled=!c.done||c.view===0;$('vaFwd').disabled=!c.done||c.view>=P.moves.length;
 document.querySelectorAll('#vaEval button').forEach(b=>b.classList.toggle('cta',+b.dataset.ev===c.ev))}
const vaMin=()=>2*+$('vaLen').value-1;   // n coups du joueur, avec les réponses adverses entre eux
function vaCount(){const n=vaTokens($('vaLine').value).length;
 $('vaNb').textContent=tx('{n} demi-coups écrits, {min} au minimum (tes coups et les réponses adverses).',{n,min:vaMin()})}

/* ----- correction ----- */
// Évaluation d'une position, une seule fois : score du camp au trait, lignes, variante
function vaEval(c,G,ms=VA_MS,multipv=3){const f=G.fen();
 return c.cache[f]??=G.game_over()?Promise.resolve({score:G.in_checkmate()?-1000:0,lines:[],pv:[],over:true})
  :Engine.move(f,ms,{multipv}).catch(e=>{delete c.cache[f];throw e})}
const vaSan=(fen,u)=>{const m=new Chess(fen).move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]||'q'});return m?m.san:''};
// Chaque coup d'une suite jugé : perte pour le camp qui joue, bons coups qu'il avait aussi, variante de Stockfish
async function vaJudge(c,fen,moves,from,tick){const G=new Chess(fen),rows=[];
 for(const [i,mv] of moves.entries()){const f=G.fen(),before=i>=from?await vaEval(c,G):null;G.move(mv.san);if(i<from)continue;
  const after=await vaEval(c,G),j=judgeMove(before,f,mv,after.score),top=winPct(before.score);tick();
  rows.push({...j,i,fen:f,mine:mv.color===c.color,pv:before.pv,
   good:before.lines.filter(l=>top-winPct(l.score)<T.imp).map(l=>vaSan(f,l.u)).filter(Boolean)})}
 return rows}
const vaMat=(G,me)=>boardOf(G).reduce((t,p)=>t+(p?(p.color===me?1:-1)*VAL[p.type]:0),0);
// Position finale pas calme : échec, mat proche, ou prises qui changent le matériel dans la suite de Stockfish
async function vaLoose(c,G){if(G.game_over())return null;const r=await vaEval(c,G),H=new Chess(G.fen()),m0=vaMat(G,c.color),moves=[];
 for(const u of r.pv.slice(0,8)){const check=H.in_check(),mv=H.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]||'q'});
  if(!mv)break;if(!check&&!mv.captured&&!mv.promotion&&!H.in_check()){H.undo();break}moves.push(mv)}
 const dm=vaMat(H,c.color)-m0,mate=r.mate!=null&&Math.abs(r.mate)<=3;
 if(mate)return {moves:playLine(G.fen(),r.pv).moves,mate:true};
 return moves.length&&(dm||G.in_check())?{moves,dm}:null}

async function vaCorrect(){const c=vaCur;if(!c||c.done||c.busy)return;
 const fen=c.m.fen,txt={cand:$('vaCand').value,line:$('vaLine').value,alt:$('vaAlt').value.split('\n').filter(l=>l.trim())};
 const known=vaNotation([txt.cand,txt.line,...txt.alt].join(' '));let map=known||(LANG==='fr'?VA_FR:VA_EN),main=vaRead(txt.line,fen,map);
 if(!known&&(main.bad||main.err)){const o=map===VA_FR?VA_EN:VA_FR,x=vaRead(txt.line,fen,o);if(x.moves.length>main.moves.length){map=o;main=x}}
 const ko=h=>vaSay('ko',h),start=new Chess(fen);
 // ce qui se voit sur l'échiquier affiché, ou ne se lit pas : à corriger, sans que cela compte
 const cands=[];for(const t of vaTokens(txt.cand)){const r=vaRead(t,fen,map);if(r.err)return ko(tx('Coups candidats :')+' '+r.err);
  if(r.bad)return ko(tx('Coup candidat {m} impossible : {why}.',{m:esc(t),why:r.bad.why}));if(!cands.includes(r.moves[0].san))cands.push(r.moves[0].san)}
 if(cands.length<Math.min(2,start.moves().length))return ko(tx('Note au moins deux coups candidats avant de calculer : c\'est là que se perdent la plupart des bons coups.'));
 if(main.err)return ko(tx('Variante principale :')+' '+main.err);
 if(main.bad?.i===0)return ko(tx('Ton premier coup, {m}, est impossible : {why}.',{m:esc(main.bad.raw),why:main.bad.why}));
 const end=vaPlay(fen,main.moves);
 if(main.n<vaMin()&&!(end.game_over()&&!main.bad))return ko(tx('Va plus loin : au moins {n} de tes coups, avec les réponses adverses ({k} demi-coups).',{n:$('vaLen').value,k:vaMin()}));
 const alts=[];for(const l of txt.alt){const from=vaBranch(l,fen,main.moves);
  if(from==null)return ko(tx('Variante secondaire « {l} » : ce numéro de coup n\'est pas dans ta variante principale.',{l:esc(l)}));
  const base=main.moves.slice(0,from),r=vaRead(l,vaPlay(fen,base).fen(),map);
  if(r.err)return ko(tx('Variante secondaire « {l} » :',{l:esc(l)})+' '+r.err);
  const moves=[...base,...r.moves];let i=from;while(i<moves.length-1&&moves[i].san===main.moves[i]?.san)i++;   // coups répétés de la variante principale
  if(moves.length||r.bad)alts.push({from:i,moves,bad:r.bad})}
 if(c.ev==null)return ko(tx('Donne aussi ton évaluation de la position finale.'));
 c.busy=true;$('vaGo').disabled=true;let k=0;const total=main.moves.length+alts.reduce((n,a)=>n+a.moves.length-a.from,0);
 const tick=()=>{if(vaCur===c)vaSay('',tx('Stockfish vérifie ta variante : coup {i} sur {n}…',{i:Math.min(++k,total),n:total}))};
 vaSay('',tx('Stockfish cherche les meilleurs coups de la position…'));
 try{const first=await vaEval(c,start,VA_FIRST_MS,VA_MULTI),rows=await vaJudge(c,fen,main.moves,0,tick);
  for(const a of alts)a.rows=await vaJudge(c,fen,a.moves,a.from,tick);
  const last=await vaEval(c,end),loose=main.bad?null:await vaLoose(c,end);if(vaCur!==c)return;
  vaResult(c,{first,rows,alts,cands,bad:main.bad,moves:main.moves,end,cp:end.turn()==='w'?last.score:-last.score,loose})}
 catch(e){if(vaCur===c)ko(tx('Stockfish n\'a pas pu démarrer (connexion internet nécessaire).'))}
 finally{c.busy=false;$('vaGo').disabled=false}}

// La première erreur, dans l'ordre du calcul, est la cause retenue : ce qui suit n'a plus de sens. Une bonne défense
// adverse examinée dans une variante secondaire n'est pas un oubli
function vaCause(c,r){const covered=j=>r.alts.some(a=>a.from===j.i&&a.rows[0]&&a.rows[0].loss<T.imp);
 const j=r.rows.find(x=>x.loss>=(x.i?T.err:T.imp)&&(x.mine||!covered(x)));
 if(j)return {k:!j.mine?'defense':j.i?'suite':j.good.some(s=>r.cands.includes(s))?'choix':'candidat',j,good:j.i};
 const good=r.moves.length;if(r.bad)return {k:'vision',good};
 const d=Math.abs(c.ev-evalBucket(r.cp));
 return {k:r.loose&&d?'arret':d>1?'eval':'ok',good}}
const vaNo=j=>`${j.no} <b>${esc(j.san)}</b>`,vaB=s=>`<b>${esc(s)}</b>`;
function vaResult(c,r){const {k,j,good}=vaCause(c,r),ok=k==='ok',fen=c.m.fen;c.done=true;c.res=r;c.cause=k;
 const id=vaId(c.m),s=srs[id]||{n:0,b:0,h:[]};s.b=ok?Math.min(s.b+1,INTERVALS.length-1):0;s.n++;s.t=Date.now();
 s.due=s.t+(ok?INTERVALS[s.b]:1)*864e5;s.h=[...s.h,[s.t,k,good,r.moves.length,r.bad?null:evalSkew(c.ev,evalBucket(r.cp),c.color)]].slice(-VA_HISTORY);srs[id]=s;saveSrs();logAct('variante');
 // variantes à rejouer : la sienne, puis celles que les boutons proposent
 c.lines=[{fen,moves:r.moves}];const line=(f,moves,label)=>{c.lines.push({fen:f,moves});return ` <button class="linkbtn" data-va="${c.lines.length-1}">${label}</button>`};
 const best=x=>line(x.fen,playLine(x.fen,x.pv).moves,tx('▶ Voir la suite'));
 const lead={ok:()=>tx('<b>Variante juste :</b> {n} demi-coups sans erreur, et la bonne évaluation au bout.',{n:good}),
  candidat:()=>tx('{m} n\'est pas le bon premier coup, et tu n\'avais pas {b} dans tes candidats.',{m:vaB(j.san),b:vaB(j.best)}),
  choix:()=>tx('Le bon coup était dans tes candidats, mais tu as choisi {m}. Stockfish joue {b}.',{m:vaB(j.san),b:vaB(j.best)}),
  defense:()=>tx('{m} n\'est pas la meilleure défense : l\'adversaire a {b}, et tes chances de gain sont alors de {p} au lieu de {q}.',{m:vaNo(j),b:vaB(j.best),p:Math.round(100-j.before)+PC,q:Math.round(100-j.now)+PC}),
  suite:()=>tx('Jusque-là tout était juste, mais {m} laisse filer l\'avantage : il fallait {b}.',{m:vaNo(j),b:vaB(j.best)}),
  vision:()=>tx('Après {n} demi-coups, {m} est impossible : {why}.',{n:good,m:vaB(r.bad.raw),why:r.bad.why}),
  arret:()=>tx('Tes coups sont justes, mais la position finale n\'était pas calme : c\'est ce qui fausse ton évaluation.'),
  eval:()=>tx('Tes coups sont justes, mais pas ton évaluation de la position finale.')}[k]();
 vaSay(ok?'ok':'ko',ok?lead:`<b>${VA_CAUSES[k][0]}.</b> ${lead}`);
 const word=x=>x.loss>=T.imp?`<span class="loss">${JUDGE_WORD[x.v]()}</span>`:`<span class="win">${JUDGE_WORD[x.v]()}</span>`;
 const also=x=>{if(x.mine)return '';const L=x.good.filter(m=>m!==x.san&&!r.alts.some(a=>a.from===x.i&&a.moves[x.i]?.san===m)).slice(0,2);
  return L.length&&x.loss<T.imp?`. <span class="muted">${tx('Autre défense à prévoir : {l}.',{l:L.map(esc).join(', ')})}</span>`:''};
 const li=x=>`<li>${vaNo(x)} : ${word(x)}${x.loss>=T.imp?'. '+(x.mine?tx('Mieux : {b}.',{b:vaB(x.best)}):tx('Meilleure défense : {b}.',{b:vaB(x.best)}))+best(x):also(x)}</li>`;
 const badLi=b=>b?`<li>${vaB(b.raw)} : <span class="loss">${tx('impossible')}</span>, ${b.why}.</li>`:'';
 let h=`<div class="why"><b>${tx('Ta variante, coup par coup')}</b><ul>${r.rows.map(li).join('')}${badLi(r.bad)}</ul><button data-va="0">${tx('▶ Rejouer cette variante')}</button></div>`;
 r.alts.forEach(a=>{h+=`<div class="why"><b>${tx('Variante secondaire')}</b><ul>${a.rows.map(li).join('')}${badLi(a.bad)}</ul>${line(fen,a.moves,tx('▶ Rejouer cette variante'))}</div>`});
 // coups candidats : les bons coups de la position, ceux qu'il a notés et ceux qu'il n'a pas vus
 const top=winPct(r.first.score),L=r.first.lines.map(l=>({san:vaSan(fen,l.u),loss:top-winPct(l.score)})),seen=new Set([...r.cands,r.moves[0].san]);
 const missed=L.filter(l=>l.loss<T.imp&&!seen.has(l.san));
 h+=`<div class="why"><b>${tx('Tes coups candidats')}</b><ul>${[...seen].map(m=>{const l=[r.rows[0],...r.alts.map(a=>a.rows[0])].find(x=>x&&!x.i&&x.san===m)||L.find(x=>x.san===m);   // déjà jugé dans une variante : même verdict
  return `<li>${vaB(m)} : ${!l?tx('hors des {n} premiers choix de Stockfish',{n:VA_MULTI}):l.loss<T.imp?`<span class="win">${tx('bon candidat')}</span>`:tx('perd {n} points de chances de gain',{n:Math.round(l.loss)})}</li>`}).join('')}</ul>`
  +`<p>${missed.length?tx('Bons coups non vus : {l}.',{l:missed.map(l=>vaB(l.san)).join(', ')}):tx('Aucun bon coup oublié.')}</p></div>`;
 if(!r.bad){const truth=evalBucket(r.cp);
  h+=`<div class="why"><b>${tx('La position finale')}</b><p>${tx('Ta réponse : {a}. Stockfish : {b} ({w} de chances de gain pour les Blancs).',{a:evalWords(c.ev),b:evalWords(truth),w:Math.round(winPct(r.cp))+PC})}</p>`
   +(r.loose?`<p>${r.loose.mate?tx('Il restait un mat à voir.'):r.loose.dm>0?txn(r.loose.dm,'Il restait des coups forcés : tu y gagnes {n} point de matériel.','Il restait des coups forcés : tu y gagnes {n} points de matériel.')
     :r.loose.dm<0?txn(-r.loose.dm,'Il restait des coups forcés : tu y perds {n} point de matériel.','Il restait des coups forcés : tu y perds {n} points de matériel.'):tx('La variante s\'arrête sur un échec : il fallait voir la réponse.')}`
     +line(r.end.fen(),r.loose.moves,tx('▶ Voir la suite'))+'</p>':'')+'</div>'}
 if(!ok)h+=`<p class="note">${VA_CAUSES[k][1]}</p>`;
 h+=`<p class="note">${tx('En partie, tu avais joué {m} ; Stockfish conseillait {b}.',{m:vaB(c.m.san),b:vaB(c.m.best)})}</p>`;
 $('vaOut').innerHTML=h;$('vaForm').hidden=true;$('vaWhy').hidden=false;c.play=c.lines[0];c.view=0;vaDraw();vaStats();renderBias()}

/* ----- bilan : de quoi viennent les erreurs de calcul ----- */
const vaHist=()=>Object.entries(srs).filter(([k])=>k.startsWith('va:')).flatMap(([,v])=>v.h||[]).sort((a,b)=>a[0]-b[0]);
function vaStats(){const H=vaHist().slice(-VA_RECENT),n=H.length,by={};H.forEach(([,k])=>by[k]=(by[k]||0)+1);
 $('vaStats').textContent=n?tx('{ok}/{n} variantes justes · {p} demi-coups justes en moyenne',{ok:by.ok||0,n,p:fmt(H.reduce((t,x)=>t+x[2],0)/n,1)}):'';
 const L=Object.keys(VA_CAUSES).filter(k=>by[k]).sort((a,b)=>by[b]-by[a]);$('vaCausesBox').hidden=!L.length;
 $('vaCauses').innerHTML=L.map((k,i)=>`<div class="goal"><div class="goalhead"><span>${VA_CAUSES[k][0]}</span><span>${by[k]} / ${n}</span></div><div class="gbar"><div style="width:${Math.round(100*by[k]/n)}%"></div></div>${i?'':`<div class="muted gdetail">${VA_CAUSES[k][1]}</div>`}<button class="linkbtn" data-train="${k}">${tx('S\'exercer : {e}',{e:VA_TRAIN[k]==='visu'?tx('Visualisation'):JG_EX[VA_TRAIN[k]][0]})}</button></div>`).join('')}
$('vaCauses').addEventListener('click',e=>{const b=e.target.closest('[data-train]');if(b)trainCause(b.dataset.train)});

/* ----- commandes ----- */
$('vaEval').innerHTML=[4,3,2,1,0].map(i=>`<button data-ev="${i}">${EVAL_LABELS[i]}</button>`).join('');
$('vaEval').addEventListener('click',e=>{const b=e.target.closest('[data-ev]');if(b&&!vaCur?.busy){vaCur.ev=+b.dataset.ev;vaDraw()}});
// Clavier d'échecs : écrit dans le dernier champ touché, sans ouvrir le clavier du téléphone
function chessKeys(el,field,done){el.innerHTML=[LANG==='fr'?['R','D','T','F','C']:['K','Q','R','B','N'],[...'abcdefgh'],[...'12345678'],['x','O-O','O-O-O','␣','⌫']]
 .map(r=>`<div>${r.map(k=>`<button type="button" data-key="${k}">${k==='␣'?tx('espace'):k}</button>`).join('')}</div>`).join('');
 el.addEventListener('click',e=>{const k=e.target.closest('[data-key]')?.dataset.key;if(!k)return;const f=field();
  f.value=k==='⌫'?f.value.slice(0,-1):f.value+(k==='␣'?' ':k);done?.()})}
chessKeys($('vaKeys'),()=>$(vaField),vaCount);
$('vaKeysBox').open=matchMedia('(pointer:coarse)').matches;
['vaCand','vaLine','vaAlt'].forEach(id=>$(id).addEventListener('focus',()=>{vaField=id;
 if(vaCur&&!vaCur.done)vaEval(vaCur,new Chess(vaCur.m.fen),VA_FIRST_MS,VA_MULTI).catch(()=>{})}));   // Stockfish se charge pendant que tu réfléchis
$('vaLine').addEventListener('input',vaCount);$('vaLen').addEventListener('change',vaCount);
$('vaGo').onclick=()=>vaCorrect();$('vaNext').onclick=()=>vaNext();
$('vaBack').onclick=()=>{if(vaCur?.done&&vaCur.view>0){vaCur.view--;vaDraw()}};
$('vaFwd').onclick=()=>{const c=vaCur;if(c?.done&&c.view<c.play.moves.length){c.view++;vaDraw()}};
$('vaOut').addEventListener('click',e=>{const c=vaCur,b=e.target.closest('[data-va]'),w=e.target.closest('[data-line]');if(!c?.done||!b&&!w)return;
 if(b)c.play=c.lines[+b.dataset.va];
 else{const l=c.expl[w.dataset.line],G=new Chess(l.fen);c.play={fen:l.fen,moves:l.moves.map(s=>G.move(s))}}
 c.view=Math.min(1,c.play.moves.length);vaDraw();$('vaBoard').scrollIntoView({block:'nearest'})});
$('vaWhy').onclick=()=>{const c=vaCur;if(!c?.done||c.busy)return;c.busy=true;$('vaWhy').hidden=true;
 const box=document.createElement('div');$('vaOut').append(box);box.innerHTML=`<p class="muted">${tx('Stockfish cherche les variantes (quelques secondes)…')}</p>`;
 explainAll(c.m.fen,c.res.first.lines[0]?vaSan(c.m.fen,c.res.first.lines[0].u):c.m.best,c.res.moves[0].san).then(x=>{c.expl=x;box.innerHTML=explainHTML(x)})
 .catch(()=>{box.innerHTML=`<p class="loss">${tx('Stockfish n\'a pas pu démarrer (connexion internet nécessaire).')}</p>`}).finally(()=>{c.busy=false})};
MODE_OPEN.variante=()=>{if(!vaCur)vaOpen()};
