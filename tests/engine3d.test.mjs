import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {Town,sunPosition,localTime,sunVector,within} from '../dist/3d/engine.mjs';
const TZ='Australia/Sydney',LAT=-33.891,LON=151.1928;
const at=(d,t)=>sunPosition(localTime(d,t,TZ),LAT,LON);
const near=(a,b,e,m)=>assert.ok(Math.abs(a-b)<=e,`${m||''} ${a} vs ${b}`);
const flat=(o={})=>new Town({about:{bounds:[-100,-100,100,100]},ground:{x0:-100,y0:-100,step:100,nx:3,ny:3,z:Array(9).fill(0)},buildings:[],trees:[],nodes:[],edges:[],names:[],...o});
const box=(x0,y0,x1,y1,more={})=>({p:[[x0,y0,x1,y0,x1,y1,x0,y1].map(v=>v*10)],h:10,s:0,...more});
test('Daylight saving: Sydney is UTC+11 in summer and UTC+10 in winter',()=>{
  assert.equal(localTime('2026-01-15','12:00',TZ).toISOString(),'2026-01-15T01:00:00.000Z');
  assert.equal(localTime('2026-07-15','12:00',TZ).toISOString(),'2026-07-15T02:00:00.000Z');
});
test('Sun: the noon sun is in the NORTH, at 90 - |lat| +/- 23.44 degrees',()=>{
  const high=d=>{let best={elevation:-90};for(let m=660;m<840;m++){const s=at(d,`${String(m/60|0).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`);if(s.elevation>best.elevation)best=s;}return best;};
  const w=high('2026-06-21'),s=high('2026-12-21');
  near(w.elevation,90-33.891-23.44,.1);near(s.elevation,90-33.891+23.44,.1);
  assert.ok(w.azimuth<1||w.azimuth>359);
  const am=at('2026-06-21','09:00'),pm=at('2026-06-21','15:00');assert.ok(am.azimuth<90&&pm.azimuth>270);
});
test('A 10 m wall throws its shadow the right way and the right length',()=>{
  const t=flat({buildings:[box(-10,0,10,5)]}),sun=sunVector({azimuth:0,elevation:45}); // sun due north, 45 degrees
  // head height 1.5 m: the shadow reaches 8.5 m south of the wall
  assert.equal(t.light(0,-8.3,1.5,sun),0);assert.equal(t.light(0,-8.7,1.5,sun),1);assert.equal(t.light(0,8,1.5,sun),1);assert.equal(t.light(11,-3,1.5,sun),1);
});
test('Courtyards and roofs on posts',()=>{
  const yard=flat({buildings:[{p:[[-200,-200,200,-200,200,200,-200,200],[-100,-100,-100,100,100,100,100,-100]],h:10,s:0}]});
  assert.equal(yard.light(0,0,1.5,sunVector({azimuth:0,elevation:80})),1);assert.equal(yard.light(0,0,1.5,sunVector({azimuth:0,elevation:30})),0);
  assert.equal(within(yard.buildings[0],0,0),false);assert.equal(within(yard.buildings[0],15,0),true);
  const roof=flat({buildings:[box(-5,-5,5,5,{h:4,low:3.5})]});
  assert.equal(roof.light(0,0,1.5,sunVector({azimuth:0,elevation:85})),0);assert.equal(roof.light(0,4.5,1.5,sunVector({azimuth:0,elevation:20})),1);
});
test('Trees dim the sun, more through the middle than the edge',()=>{
  const t=flat({trees:[0,0,40,100,0]}),sun=sunVector({azimuth:90,elevation:89});
  const mid=t.light(0,0,1.5,sun),rim=t.light(3.7,0,1.5,sun);assert.ok(mid<.15&&rim>mid&&rim<1);assert.equal(t.light(6,0,1.5,sun),1);
});
const town=new Town(JSON.parse(fs.readFileSync(new URL('../dist/3d/scene.json',import.meta.url),'utf8')));
test('Real scene: same walking network as the 2D app, and the grid walk matches brute force',()=>{
  const g=JSON.parse(fs.readFileSync(new URL('../data/graph.json',import.meta.url),'utf8'));
  assert.equal(town.nodes.length,g.nodes.length);assert.equal(town.edges.length,g.edges.length);
  const sun=sunVector(at('2026-07-15','15:30')),one=new Town({...town.raw});let shade=0;
  for(const c of one.cells){c.top=1e9;} // no skipping
  for(let i=0;i<400;i++){const e=town.edges[(i*7919)%town.edges.length],[x,y]=e.xy[0],z=town.groundZ(x,y)+1.5,a=town.light(x,y,z,sun);near(a,one.light(x,y,z,sun),1e-9);shade+=a<.5;}
  assert.ok(shade>40&&shade<380,`shade ${shade}`);
});
test('Routes: shortest is shortest, and the shady one has the least cost and never more cost than the others',()=>{
  const sun=sunVector(at('2026-01-15','15:30')),E=town.edgeSun(sun),P=town.raw.places,n=p=>town.nearestNode(...p.xy).node;let better=0;
  for(const a of P)for(const b of P)if(a!==b){
    const s=town.route(n(a),n(b),()=>0,0,E),c=town.route(n(a),n(b),i=>1-town.edges[i].canopy,3,E),r=town.route(n(a),n(b),i=>E[i],3,E),cost=q=>q.length+3*q.sun;
    assert.ok(s.length<=c.length+1e-6&&s.length<=r.length+1e-6);assert.ok(cost(r)<=cost(s)+1e-6&&cost(r)<=cost(c)+1e-6);near(cost(r),r.cost,1e-6);better+=r.sun<s.sun-1;
  }
  assert.ok(better>5,`better ${better}`);
});
