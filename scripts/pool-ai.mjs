// Plans from the same public table a phone receives; no hidden state.
import { simulatePool, POCKETS, validCue } from '../src/games/sports/physics.ts';
export function placeCue(balls) {
  for (let x=100;x<950;x+=50) for(let y=100;y<450;y+=50)
    if(validCue({x,y},balls)) return {x,y};
  throw new Error('No clear cue placement');
}
export function planPool(g) {
  if(g.breaking) return {angle:0,power:100};
  const cue=g.balls.find(b=>b.id===0), own=g.groups[g.team];
  const group=id=>id>0&&id<8?'solids':id>8?'stripes':null;
  const targets=g.balls.filter(b=>!b.sunk&&b.id!==0&&b.id!==8&&(g.practice||!own||group(b.id)===own));
  if(!targets.length) targets.push(g.balls.find(b=>b.id===8));
  let best={angle:0,power:60}, score=-Infinity;
  for(const b of targets) for(const p of POCKETS) {
    const d=Math.hypot(p.x-b.x,p.y-b.y), ghost={x:b.x-(p.x-b.x)/d*28,y:b.y-(p.y-b.y)/d*28};
    const angle=Math.atan2(ghost.y-cue.y,ghost.x-cue.x);
    for(const power of [22,35,50,70,100]) {
      const shot=simulatePool(g.balls,angle,power);
      const legal=targets.some(t=>t.id===shot.first);
      const value=shot.pocketed.filter(n=>targets.some(t=>t.id===n)).length*100
        -(shot.pocketed.includes(0)?300:0)-(shot.pocketed.includes(8)&&targets[0].id!==8?1000:0)
        +(legal?10:-100)+(shot.railAfterContact?1:0);
      if(value>score){score=value;best={angle,power};}
    }
  }
  return best;
}
