// node --test tests/gameplay.test.cjs
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const vm=require('node:vm');

// 단일 HTML 배포본의 실제 전투 코드를 사용한다. 렌더링, 사운드, 저장만 분리한다.
const source=readFileSync(join(__dirname,'..','index.html'),'utf8');
function section(from,to){
  const start=source.indexOf(from),end=source.indexOf(to,start+from.length);
  assert.ok(start>=0&&end>start,from);
  return source.slice(start,end);
}
const program=new vm.Script([
  section('const W = 480','let AC=null'),
  section('let uid=1','const wrap=$("wrap")'),
  section('const PASSIVE_DEFS=','function openLevelUp()'),
  section('function selectLane(to)','roads.forEach((btn,i)=>btn.onclick'),
  'Math.random=mulberry(124); G=newGame();'
].join('\n'));
function boot(){
  const noop=()=>{};
  const ctx=vm.createContext({
    localStorage:{getItem:()=>null,setItem:noop},
    beep:noop,jingle:noop,sfxShoot:noop,sfxGate:noop,setTimeout:noop,vibrate:noop,
    spawnFloatText:noop,burstWorld:noop,ringFx:noop,ultFx:noop,
    showGameOver:noop,showClear:noop,openLevelUp:()=>{ctx.state.state='levelup';}
  });
  program.runInContext(ctx);
  ctx.state=vm.runInContext('G',ctx);
  return ctx;
}
test('첫 무리는 예고한 레인에서 나오며 첫 파란 게이트와 벽은 유지된다',()=>{
  const c=boot(), g=c.state;
  c.startWave(1);
  const predicted=g.incoming;
  assert.equal(g.gates.find(x=>x.lane===1).t,'x2');
  assert.ok(g.walls.length);
  for(let i=0;i<64;i++)c.update(1/60);
  assert.equal(g.reds[0].lane,predicted);
  assert.notEqual(g.incoming,predicted);
  assert.equal(g.dmgBuffMul,2);
});
test('같은 레인의 가장자리에 있는 적도 자동 조준한다',()=>{
  const c=boot(),g=c.state;
  const mob=c.spawnRed('normal',208,450);
  mob.vx=0;
  c.fireGun();
  for(let i=0;i<24;i++)c.updateBullets(1/60);
  assert.equal(mob.dead,true);
});
test('사격 후 이동해도 발사 당시 약점 배율이 적용된다',()=>{
  const c=boot(),g=c.state;
  const mob=c.spawnRed('tank',240,495);
  mob.species={types:[{id:'fire',weak:'electric'}]};
  g.crit=0;
  c.spawnBullet(240,520,0); c.selectLane(0);
  c.updateBullets(.03);
  assert.ok(Math.abs(mob.maxHp-mob.hp-g.gunDmg*1.5)<1e-6);
});
test('부채꼴과 포탑 사격, 회피 후 남은 탄은 함정을 깨지 않는다',()=>{
  const c=boot(),g=c.state;
  const gate=c.makeGate(400,1,'div2');
  g.gates=[gate];
  for(const opts of [{turret:true},{fan:true},{}])c.spawnBullet(240,405,0,opts);
  c.selectLane(2); c.updateBullets(.02);
  assert.equal(gate.hp,gate.maxHp);
  c.selectLane(1); c.spawnBullet(240,405,0); c.updateBullets(.02);
  assert.ok(gate.hp<gate.maxHp);
});
test('한 프레임에서 레벨업 후 남은 경험치를 잃지 않는다',()=>{
  const c=boot(),g=c.state;
  g.xp=g.xpNext-1;
  c.dropGem(240,690,1); c.dropGem(240,690,12);
  c.updateGems(.01);
  assert.equal(g.level,2);
  assert.equal(g.xp,12);
  assert.equal(g.gems.length,0);
});
test('두 레인 강타의 완벽 회피, 일반 회피, 재진입 피격을 구별한다',()=>{
  for(const [time,route,bonus,damage] of [[.39,[2],20,0],[.6,[2],0,0],[.3,[2,0],0,12],[.3,[0],0,12]]){
    const c=boot(),g=c.state;
    g.wave=5;
    const boss=c.spawnBoss(0);
    g.bossAtk={lane:0,lanes:[0,1],t:time};
    route.forEach(c.selectLane);
    c.bossAI(boss,time+.01);
    assert.equal(g.champ,bonus);
    assert.equal(g.baseMax-g.baseHP,damage);
    assert.equal(g.perfectDodges,bonus?1:0);
  }
});
test('처치가 확정된 적은 같은 프레임에 기지를 공격하지 않는다',()=>{
  const c=boot(),g=c.state;
  c.startWave(1);
  const u=c.spawnRed('normal',240,734);
  c.damageRed(u,10,'bullet');
  c.update(.02);
  assert.equal(g.baseHP,g.baseMax);
});
test('10스테이지 방어 후 반격, 코어 파괴와 시간 종료 모두 보상을 한 번만 지급한다',()=>{
  for(const destroyed of [false,true]){
    const c=boot(),g=c.state;
    c.startWave(10); c.waveCleared(); g.breakTimer=.001;
    c.update(.01);
    assert.equal(g.counter,true);
    const before=g.runCoins;
    if(destroyed){
      g.portalHP=100; c.fireUlt();
    }else g.counterT=.001;
    c.update(.01);
    assert.equal(g.state,'clear');
    assert.equal(g.runCoins-before,destroyed?300:80);
  }
});
test('연속 전투를 시뮬레이션하여 1~10스테이지와 무한 모드 전환을 확인한다',()=>{
  const c=boot(),g=c.state;
  c.startWave(1);
  // 장기 진행 중 상태 전환을 확인하기 위해 기지 체력을 충분히 준다.
  g.baseHP=g.baseMax=5000;
  let reached=0, bosses=new Set();
  for(let frame=0;frame<60*900&&g.state!=='clear';frame++){
    if(g.state==='levelup'){
      const choices=c.buildChoices();
      assert.equal(choices.length,3);
      c.applyChoice(choices[0]);
      g.state='playing';
      c.gainXP(0);
      continue;
    }
    assert.equal(g.state,'playing');
    if(g.boss)bosses.add(g.wave);
    if(frame%30===0){
      const target=g.reds.reduce((a,b)=>a&&a.y>b.y?a:b,null);
      if(target)c.selectLane(target.lane);
      if(g.reds.length>9)c.fireUlt();
      if(g.champ===100)c.spawnChampion();
    }
    c.update(1/60);
    reached=Math.max(reached,g.wave);
    assert.ok(Number.isFinite(g.baseHP)&&Number.isFinite(g.xp));
  }
  assert.deepEqual([...bosses],[5,10]);
  assert.equal(reached,10);
  assert.equal(g.state,'clear');
  g.state='playing';
  c.startWave(11);
  c.update(.01);
  assert.equal(g.counter,false);
  assert.equal(g.endless,true);
  assert.equal(g.wave,11);
});
test('선점은 예고 뒤 이동하고 첫 출현까지 유지한 경우에만 무리당 한 번 지급한다',()=>{
  for(const [route,expected] of [[[],0],[[0],2],[[0,2],0],[[0,1,0],2]]){
    const c=boot(),g=c.state;
    c.startWave(1);
    g.incoming=route.length?0:1;
    g.spawnTimer=.01;
    route.forEach(c.selectLane);
    for(let i=0;i<22;i++)c.update(.02);
    assert.equal(g.claimBonus,expected);
    assert.equal(g.runCoins,expected);
  }
});
