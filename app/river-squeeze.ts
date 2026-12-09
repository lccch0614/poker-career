// Normalized coordinates keep the same pip layout at every card size.
export type Pip = { x: number; y: number; inverted?: boolean };
export type PeelRect = { x: number; y: number; width: number; height: number };
export type PeelEdge = 'left' | 'right' | 'top' | 'bottom' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

export function cardPips(rank: number): Pip[] {
  const paired = (ys: number[]) => ys.flatMap(y => [{ x: .30, y, inverted: y > .5 }, { x: .70, y, inverted: y > .5 }]);
  switch (rank) {
    case 14: return [{ x: .5, y: .5 }];
    case 2: return [{ x:.5, y:.28 }, { x:.5, y:.72, inverted:true }];
    case 3: return [{ x:.5, y:.25 }, { x:.5, y:.5 }, { x:.5, y:.75, inverted:true }];
    case 4: return paired([.27,.73]);
    case 5: return [...paired([.27,.73]), { x:.5, y:.5 }];
    case 6: return paired([.23,.5,.77]);
    case 7: return [...paired([.23,.5,.77]), { x:.5, y:.365 }];
    case 8: return [...paired([.23,.5,.77]), { x:.5, y:.365 }, { x:.5, y:.635, inverted:true }];
    case 9: return [...paired([.20,.40,.60,.80]), { x:.5, y:.5 }];
    case 10: return [...paired([.20,.40,.60,.80]), { x:.5, y:.30 }, { x:.5, y:.70, inverted:true }];
    default: return [];
  }
}
export function peelEdge(x: number, y: number): PeelEdge {
  const horizontal = x < .25 ? 'left' : x > .75 ? 'right' : '';
  const vertical = y < .2 ? 'top' : y > .8 ? 'bottom' : '';
  if (horizontal && vertical) return `${vertical}-${horizontal}` as PeelEdge;
  if (horizontal) return horizontal;
  if (vertical) return vertical;
  return (['left','right','top','bottom'] as const).reduce((best, edge) => ({ left:x, right:1-x, top:y, bottom:1-y }[edge] < { left:x, right:1-x, top:y, bottom:1-y }[best] ? edge : best));
}
export function peelRect(edge: PeelEdge, dx: number, dy: number): PeelRect | null {
  const xDepth = Math.max(0, Math.min(1, edge.includes('left') ? dx : edge.includes('right') ? -dx : 0));
  const yDepth = Math.max(0, Math.min(1, edge.includes('top') ? dy : edge.includes('bottom') ? -dy : 0));
  const corner = edge.includes('-');
  if (corner) {
    const depth = Math.max(xDepth, yDepth);
    if (depth < .005) return null;
    return { x:edge.includes('right') ? 1-depth : 0, y:edge.includes('bottom') ? 1-depth : 0, width:depth, height:depth };
  }
  const depth = Math.max(xDepth, yDepth);
  if (depth < .005) return null;
  // A side pull avoids corner indices until the player deliberately reaches the corner.
  return edge === 'left' || edge === 'right'
    ? { x: edge === 'right' ? 1-depth : 0, y:.14, width:depth, height:.72 }
    : { x:.15, y:edge === 'bottom' ? 1-depth : 0, width:.70, height:depth };
}

// Render the face only inside the areas the player has physically exposed.
// No hidden rank or suit is mounted as text, an image URL, or an accessibility label.
export function drawSqueezeCard(canvas:HTMLCanvasElement, rank:number, label:string, symbol:string, red:boolean, rectangles:PeelRect[], active:PeelRect|null) {
  const ctx=canvas.getContext("2d");
  if(!ctx)return;
  ctx.setTransform(2,0,0,2,0,0);
  ctx.clearRect(0,0,240,336);
  const rounded=(x:number,y:number,w:number,h:number,r:number)=>{
    ctx.beginPath();ctx.roundRect(x,y,w,h,r);
  };
  const text=(value:string,x:number,y:number,size:number,color:string,bold=false)=>{
    ctx.font=`${bold?"bold ":""}${size}px Georgia, serif`;ctx.fillStyle=color;ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillText(value,x,y);
  };
  ctx.save();
  rounded(1,1,238,334,12);ctx.clip();
  ctx.fillStyle="#123b3c";ctx.fillRect(0,0,240,336);
  ctx.strokeStyle="#286c60";ctx.lineWidth=5;
  for(let i=-336;i<240;i+=16){
    ctx.beginPath();ctx.moveTo(i,0);ctx.lineTo(i+336,336);ctx.stroke();
  }
  rounded(3,3,234,330,12);ctx.strokeStyle="#e3cf9b";ctx.lineWidth=5;ctx.stroke();
  rounded(22,22,196,292,9);ctx.strokeStyle="#d7c18c";ctx.lineWidth=2;ctx.stroke();
  text("♠",120,165,58,"#e5d29b");
  if(rectangles.length){
    ctx.save();
    ctx.beginPath();
    for(const area of rectangles)ctx.rect(area.x*240,area.y*336,area.width*240,area.height*336);
    ctx.clip();
    ctx.fillStyle="#fffdf7";ctx.fillRect(0,0,240,336);
    const ink=red?"#b22132":"#152a31";
    const corner=()=>{text(label,20,21,21,ink,true);text(symbol,20,43,21,ink,true)};
    corner();ctx.save();ctx.translate(120,168);ctx.rotate(Math.PI);ctx.translate(-120,-168);corner();ctx.restore();
    if(rank>=11 && rank<=13){
      rounded(58,65,124,206,10);ctx.fillStyle="#e9d8ad";ctx.fill();ctx.strokeStyle="#a7874d";ctx.lineWidth=4;ctx.stroke();
      const robe=new Path2D("M120 77 L157 118 L141 165 L160 219 L120 260 L80 219 L99 165 L83 118 Z");
      ctx.fillStyle=red?"#a63442":"#286157";ctx.fill(robe);ctx.strokeStyle="#c29a58";ctx.stroke(robe);
      ctx.beginPath();ctx.arc(120,140,23,0,Math.PI*2);ctx.fillStyle="#f8e3b5";ctx.fill();
      ctx.fillStyle="#dfb867";ctx.fill(new Path2D("M99 119 L104 99 L120 109 L136 99 L141 119 Z"));
      text(label,120,210,34,ink,true);text(symbol,120,248,26,ink);
    } else {
      for(const pip of cardPips(rank)){
        ctx.save();ctx.translate(pip.x*240,pip.y*336);
        if(pip.inverted)ctx.rotate(Math.PI);
        text(symbol,0,0,rank===14?64:35,ink);ctx.restore();
      }
    }
    ctx.restore();
  }
  if(active){rounded(active.x*240,active.y*336,active.width*240,active.height*336,3);ctx.strokeStyle="#102b2559";ctx.lineWidth=5;ctx.stroke();}
  ctx.restore();
}
