// This renderer receives presentation data only. It never reads game state or storage.
function element(tag, className, parent) {
  const node = document.createElement(tag);
  node.className = className;
  parent.append(node);
  return node;
}
function write(node, value) {
  if (node.textContent !== value) node.textContent = value;
}
function cardGroup(parent, count) {
  return Array.from({length: count}, () => {
    const node = element('span', 'pt-card', parent);
    const corner = element('b', '', node);
    const suit = element('i', '', node);
    const foot = element('small', '', node);
    return (card = '') => {
      if (node.dataset.card === card) return;
      node.dataset.card = card;
      const back = card==='🂠';
      node.classList.toggle('pt-card-back',back);
      const rank = back?'':card.slice(0,-1), symbol = back?'':card.slice(-1);
      node.classList.toggle('red', symbol === '♥' || symbol === '♦');
      write(corner, rank); write(suit, symbol); write(foot, rank);
      node.setAttribute('aria-label', back?'隱藏的牌':card || '未發牌');
    };
  });
}
function createSeat(parent,onSelect,index) {
  const seat = element('button','pt-seat',parent);
  seat.type = 'button';
  seat.dataset.motionSeat=String(index);
  seat.onclick = () => onSelect(index);
  const identity = element('span','pt-identity',seat);
  const badge = element('span','pt-position',identity);
  const name = element('strong','pt-name',identity);
  const stack = element('b','pt-stack',seat);
  const commitment = element('span','pt-commitment',seat);
  element('i','pt-wager-chip',commitment).setAttribute('aria-hidden','true');
  const wager = element('span','pt-wager',commitment);
  const action = element('small','pt-action',seat);
  const state = element('small','pt-seat-state',seat);
  const award = element('small','pt-seat-award',seat);
  const hud = element('small','pt-stats',seat);
  const pocket = element('span','pt-pocket',seat);
  const cards = cardGroup(pocket,2);
  return data => {
    seat.dataset.slot = data.slot;
    seat.classList.toggle('folded',data.folded);
    seat.classList.toggle('acting',data.acting);
    seat.classList.toggle('winner',!!data.winner);
    write(award,data.award || '');
    write(badge,data.position);write(name,data.name);
    seat.classList.toggle('recent-action', Boolean(data.recent));
    write(wager,data.bet);
    commitment.classList.toggle('funded',Boolean(data.bet));
    write(stack,data.stack);
    write(action,data.acting ? (index===0 ? '輪到你' : '行動中') : '');
    write(state,data.winner ? '勝出' : data.out ? '出局' : data.folded ? '棄牌' :
      data.allIn ? '全押' : data.showdown ? '攤牌' : data.recent?.split(' ')[0] || '');
    write(hud,data.stats);
    const cardSummary=data.cards[0]==='🂠' ? '底牌未揭開' : data.cards.join(' ');
    const summary=[data.name,data.position,'剩餘 '+data.stack,data.bet && '本輪已下注 '+data.bet,
      action.textContent,state.textContent,award.textContent,cardSummary,data.stats].filter(Boolean).join(' · ');
    seat.title=summary;
    seat.setAttribute('aria-label',summary);
    cards.forEach((update,i)=>update(data.cards[i]));
    pocket.querySelectorAll('.pt-card').forEach((node,i)=>{
      node.classList.toggle('card-winning',!!data.winningCards?.includes(i));
      node.classList.toggle('card-unused',!!data.winner && !!data.winningCards && !data.winningCards.includes(i));
    });
  };
}
export function mountPortraitTable(root,onSelect) {
  const surface = element('div','pt-surface',root);
  const deck = element('span','pt-deck',surface);
  deck.dataset.motionDeck='';
  deck.setAttribute('aria-hidden','true');
  const centre = element('div','pt-centre',surface);
  const pot = element('div','pt-pot',centre);
  element('i','pt-chips',pot).setAttribute('aria-hidden','true');
  const potLabel=element('small','',pot);
  write(potLabel,'底池');
  pot.title='總底池（包含本輪已下注籌碼）';
  const amount = element('strong','',pot);
  const board = cardGroup(element('div','pt-board',centre),5);
  const details = element('details','pt-pots',centre);
  write(element('summary','',details),'底池明細');
  const lines = element('div','',details);
  const message = element('div','pt-message',centre);
  message.dataset.motionStatus='';
  const hint = element('div','pt-strength',centre);
  const seats = [];
  return {
    update(view) {
      details.hidden = view.pots.length<2;
      if(details.hidden) details.open=false;
      surface.dataset.seats=String(view.seats.length);
      write(lines,view.pots.join('\n'));
      write(potLabel,view.potLabel || "底池");
      write(amount,view.pot);write(message,view.message);write(hint,view.hint);
      board.forEach((update,i)=>update(view.board[i]));
      surface.querySelectorAll('.pt-board .pt-card').forEach((node,i)=>{
        node.classList.toggle('card-winning',!!view.winningBoard?.includes(i));
        node.classList.toggle('card-unused',!!view.winningBoard?.length && !view.winningBoard.includes(i));
      });
      if(seats.length!==view.seats.length){
        surface.querySelectorAll('.pt-seat').forEach(node=>node.remove());
        seats.length=0;
        view.seats.forEach((_,i)=>seats.push(createSeat(surface,onSelect,i)));
      }
      view.seats.forEach((data,i)=>seats[i](data));
    },
    destroy(){surface.remove()}
  };
}

// Input nodes stay mounted across AI ticks so a drag or typed amount keeps focus.
export function mountBetDock(root) {
  root.innerHTML = `<div class="pt-decision"><strong role="status"></strong><button class="action hint-action">✦ 提示</button></div><div class="raise-presets" aria-label="快捷下注尺度"></div>
    <div class="raise-input-row"><button type="button" aria-label="減少注碼">−</button>
    <input aria-label="加注額滑桿" type="range" step="0.5">
    <button type="button" aria-label="增加注碼">＋</button>
    <label>至 <input type="number" aria-label="輸入下注總額" inputmode="decimal" step="0.5"></label></div>
    <div class="pt-size-preview"><small class="raise-cost"></small><small class="pt-range"></small></div>
    <div class="pt-choices"><button class="action secondary danger"></button><button class="action secondary call-action"></button><button class="action primary"></button></div>`;
  const presets = root.querySelector('.raise-presets');
  const slider = root.querySelector('input[type=range]');
  const amount = root.querySelector('input[type=number]');
  const [minus,plus] = root.querySelectorAll('.raise-input-row button');
  const [fold,call,raise] = root.querySelectorAll('.pt-choices button');
  const hint = root.querySelector('.hint-action');
  let view;
  slider.oninput = () => view.select(Number(slider.value));
  amount.onblur = () => {
    if(amount.value.trim() && Number.isFinite(amount.valueAsNumber)) view.select(amount.valueAsNumber);
    else if(amount.validity.badInput) view.invalid?.();
    amount.value = String(view.value);
  };
  amount.onkeydown = e => {if(e.key==='Enter') amount.blur()};
  minus.onclick = () => view.select(view.value-.5);
  plus.onclick = () => view.select(view.value+.5);
  let submitted = '';
  function submit(action,button) {
    const decision = view.decision;
    if (submitted === decision) return;
    if (action() !== false) {
      submitted = decision;
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches && button.animate)
        try { button.animate([{scale:".97"},{scale:"1"}],{duration:100}); } catch {}
    }
  }
  fold.onclick = () => submit(view.fold,fold);
  call.onclick = () => submit(view.call,call);
  raise.onclick = () => submit(view.raise,raise);
  hint.onclick = () => view.hint();
  return {
    update(next) {
      view=next;
      write(root.querySelector('.pt-decision strong'),next.prompt);
      write(root.querySelector('.pt-range'),next.range);
      root.dataset.sizing=String(next.canRaise); root.dataset.turn=String(next.turn);
      const key=next.presets.map(item=>item.id).join('/');
      if(presets.dataset.key!==key){
        presets.dataset.key=key;
        presets.replaceChildren();
        for(const item of next.presets){
          const button=element('button',item.id==='allin'?'preset-allin':'',presets);
          write(button,item.label);
          button.onclick=()=>view.preset(item.id);
        }
      }
      const selected = next.presets.findIndex(item=>item.target===next.value);
      [...presets.children].forEach((button,index)=>{
        button.disabled=!next.canRaise;
        button.setAttribute('aria-pressed',String(next.canRaise && index===selected));
      });
      for(const input of [slider,amount]){
        input.min=String(next.min);input.max=String(next.max);input.disabled=!next.canRaise;
        if(input!==amount || document.activeElement!==amount) input.value=String(next.value);
      }
      minus.disabled=!next.canRaise || next.value<=next.min;
      plus.disabled=!next.canRaise || next.value>=next.max;
      fold.disabled=!next.canFold;call.disabled=hint.disabled=!next.turn;raise.disabled=!next.canRaise;
      write(fold,next.foldLabel);write(call,next.callLabel);write(raise,next.raiseLabel);
      write(root.querySelector('.raise-cost'),next.cost);
      hint.setAttribute('aria-pressed',String(next.hintOpen));
    },
    destroy(){root.replaceChildren()}
  };
}
