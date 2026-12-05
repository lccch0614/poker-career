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
    const update = (card = '') => {
      if (node.dataset.card === card) return;
      node.dataset.card = card;
      const rank = card.slice(0,-1), symbol = card.slice(-1);
      node.classList.toggle('red', symbol === '♥' || symbol === '♦');
      write(corner, rank); write(suit, symbol); write(foot, rank);
      node.setAttribute('aria-label', card || '未發牌');
    };
    return {node,update};
  });
}
function createSeat(parent,onSelect,index) {
  const seat = element('button','pt-seat',parent);
  seat.type = 'button';
  seat.onclick = () => onSelect(index);
  element('span','pt-avatar',seat).setAttribute('aria-hidden','true');
  const badge = element('span','pt-position',seat);
  const name = element('strong','pt-name',seat);
  const stack = element('b','pt-stack',seat);
  const wager = element('span','pt-wager',seat);
  const action = element('small','pt-action',seat);
  const hud = element('small','pt-stats',seat);
  const pocket = element('span','pt-pocket',seat);
  const cards = cardGroup(pocket,2);
  const update = data => {
    seat.dataset.slot = data.slot;
    seat.classList.toggle('folded',data.folded);
    seat.classList.toggle('acting',data.acting);
    seat.classList.toggle('has-cards',data.cards.length > 0);
    write(badge,data.position);write(name,data.name);
    seat.classList.toggle('recent-action', Boolean(data.recent));
    write(wager,data.recent?.replace('ALL-IN','全押') || data.wagerLabel || data.bet);
    wager.classList.toggle('has-chip',Boolean(data.bet));
    write(stack,data.stack);write(action,data.acting ? (index===0 ? '輪到你' : '行動中') : '');write(hud,data.stats);
    seat.title = [data.name,data.position,data.stack,data.action,data.stats].filter(Boolean).join(' · ');
    cards.forEach((card,i)=>card.update(data.cards[i]));
  };
  return {seat,stack,update};
}
export function mountPortraitTable(root,onSelect) {
  const surface = element('div','pt-surface',root);
  const centre = element('div','pt-centre',surface);
  const pot = element('div','pt-pot',centre);
  element('i','pt-chips',pot).setAttribute('aria-hidden','true');
  write(element('small','',pot),'底池');
  const amount = element('strong','',pot);
  const details = element('details','pt-pots',centre);
  write(element('summary','',details),'底池明細');
  const lines = element('div','',details);
  const board = cardGroup(element('div','pt-board',centre),5);
  const message = element('div','pt-message',centre);
  const hint = element('div','pt-strength',surface);
  const seats = [];
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const animations = new Map();
  let previousHand;
  let heroWasActing = false;
  let previousMotionId;

  function cancelAnimations() {
    for (const animation of animations.values()) animation.cancel();
    animations.clear();
  }

  function play(node, name, keyframes, duration, delay = 0) {
    if (!node?.animate) return;
    animations.get(node)?.cancel();
    const animation = node.animate(keyframes, {duration, delay, easing:'ease-out', fill:'backwards'});
    animation.id = name;
    animations.set(node, animation);
    animation.onfinish = () => {
      if (animations.get(node) === animation) animations.delete(node);
    };
  }

  reducedMotion.addEventListener('change', cancelAnimations);

  function updateMotion(view) {
    const motion = view.motion;
    const heroActing = view.seats[0]?.acting;
    const sameHand = previousHand === view.hand;
    const freshMotion = motion && motion.id !== previousMotionId;
    const newHeroTurn = heroActing && !(sameHand && heroWasActing);
    const hasPreviousView = previousHand !== undefined;
    previousHand = view.hand;
    previousMotionId = motion?.id;
    heroWasActing = heroActing;

    if (!sameHand) cancelAnimations();
    if (!view.motionMode || view.motionMode === 'off' || reducedMotion.matches) {
      cancelAnimations();
      return;
    }
    if (!hasPreviousView) return;

    const speed = view.motionMode === 'fast' ? .55 : 1;
    const pulse = [{transform:'scale(1)'}, {transform:'scale(1.13)',offset:.35}, {transform:'scale(1)'}];
    if (newHeroTurn) {
      play(seats[0]?.seat, 'portrait-hero-turn', [
        {boxShadow:'0 0 0 0 #edc14a'},
        {boxShadow:'0 0 0 6px #edc14a55',offset:.4},
        {boxShadow:'0 0 0 1px #edc14a'},
      ], 320*speed);
    }
    if (!sameHand || !freshMotion) return;

    if (motion.boardFrom !== null) {
      for (let i=motion.boardFrom; i<view.board.length; i+=1) {
        play(board[i].node, 'portrait-board-reveal', [
          {opacity:0,transform:'translateY(-9px) rotateX(-55deg)'},
          {opacity:1,transform:'translateY(0) rotateX(0)'},
        ], 230*speed, (i-motion.boardFrom)*55*speed);
      }
    }
    if (motion.chipSeat !== null && !motion.winners.length) {
      play(amount, 'portrait-pot-update', pulse, 240*speed);
    }
    for (const winner of motion.winners) {
      play(seats[winner]?.stack, 'portrait-pot-winner', pulse, 300*speed);
    }
  }

  return {
    update(view) {
      details.hidden = view.pots.length<2;
      if(details.hidden) details.open=false;
      write(lines,view.pots.join('\n'));
      write(amount,view.pot);write(message,view.message);write(hint,view.hint);
      board.forEach((card,i)=>card.update(view.board[i]));
      if(seats.length!==view.seats.length){
        surface.querySelectorAll('.pt-seat').forEach(node=>node.remove());
        seats.length=0;
        view.seats.forEach((_,i)=>seats.push(createSeat(surface,onSelect,i)));
      }
      view.seats.forEach((data,i)=>seats[i].update(data));
      updateMotion(view);
    },
    destroy(){
      cancelAnimations();
      reducedMotion.removeEventListener('change', cancelAnimations);
      surface.remove();
    }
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
    amount.value = String(view.value);
  };
  amount.onkeydown = e => {if(e.key==='Enter') amount.blur()};
  minus.onclick = () => view.select(view.value-.5);
  plus.onclick = () => view.select(view.value+.5);
  let submitted = '';
  function submit(action) {
    const decision = view.decision;
    if (submitted === decision) return;
    if (action() !== false) submitted = decision;
  }
  fold.onclick = () => submit(view.fold);
  call.onclick = () => submit(view.call);
  raise.onclick = () => submit(view.raise);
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
