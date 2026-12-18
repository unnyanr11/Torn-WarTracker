const assert = require("node:assert/strict");

async function main() {
  const { formatTimer, formatWarTimer, priority, rosterModel, orderedRoster } = await import("../src/model.mjs");
  const { normalizeMembers, normalizeWars, TornApi } = await import("../src/api.mjs");
  for (const [seconds, expected] of [[1,"critical"],[15,"critical"],[16,"veryhigh"],[60,"veryhigh"],[61,"high"],[300,"high"],[301,"medium"],[900,"medium"],[901,"low"],[0,"critical"]]) {
    assert.equal(priority({state:"Hospital", until:1000+seconds}, 1000).key, expected);
  }
  assert.equal(priority({state:"Okay"},1000).key,"ready");
  assert.equal(priority({state:"Hospital"},1000).left,null);
  assert.equal(priority({state:"Traveling"},1000).left,null);
  assert.equal(priority({state:"Hospital",until:999},1000).label,"Check status");
  assert.equal(formatTimer(3661),"01:01:01");
  assert.equal(formatTimer(0),"00:00");
  assert.equal(formatWarTimer(3601),"01:00:01");
  assert.equal(formatWarTimer(86400),"1d 00:00:00");

  const members = normalizeMembers({ members: [
    {id:42,name:"Example",level:19,status:{state:"Hospital",until:1050}},
    {id:43,name:"Ready",status:{state:"Okay"}},
    {id:44,name:"Shorter",status:{state:"Hospital",until:1010}},
    {id:45,name:"Away",status:{state:"Traveling"}},
  ] });
  assert.deepEqual(members[0], {id:"42",name:"Example",level:19,state:"Hospital",until:1050});
  const watched = new Set(["42","43","44"]);
  const model = rosterModel(members, watched, "watch", "", 1000);
  assert.deepEqual(model.groups.hospital.map(row=>row.member.id), ["44","42"]);
  assert.equal(model.ready,1);
  assert.equal(model.critical,2);
  assert.equal(model.next,10);
  assert.equal(model.nextName,"Shorter");
  assert.equal(model.total,4);
  assert.equal(rosterModel(members, watched, "ready", "", 1000).groups.ready.length,1);
  assert.strictEqual(orderedRoster(members), orderedRoster(members));
  assert.notStrictEqual(orderedRoster([...members]), orderedRoster(members));
  assert.equal(model.groups.other.length,0);
  assert.equal(rosterModel(members,watched,"all","short",1000).groups.hospital.length,1);

  const fixture = { rankedwars: [
    {id:5,start:2000,end:0,factions:[{id:1,name:"Own",score:0},{id:2,name:"Enemy",score:0}]},
    {id:6,start:3000,end:0,factions:[{id:9,name:"Not ours"},{id:8,name:"Unrelated"}]},
  ] };
  assert.equal(normalizeWars(fixture,1).length,1);
  assert.equal(normalizeWars(fixture,1)[0].opponent,2);

  // Test-only fixtures; these are never included in the application runtime.
  const originalFetch = global.fetch;
  let calls = 0, activeWar = true, fail = false;
  global.fetch = async (url, options) => {
    calls++;
    assert.equal(url.origin, "https://api.torn.com");
    assert.equal(options.headers.Authorization, "ApiKey test-only");
    assert.equal(options.redirect, "error");
    assert.equal(options.credentials, "omit");
    if (fail) return new Response(JSON.stringify({error:{code:2,error:"sensitive response text"}}), {status:403});
    const value = url.pathname.endsWith("user/basic") ? {profile:{id:101,name:"Test player"}} :
      url.pathname.endsWith("user/faction") ? {faction:{id:1,name:"Own"}} :
      url.pathname.endsWith("faction/wars") ? {wars:{ranked:activeWar ? {war_id:5,start:2000,end:null,factions:fixture.rankedwars[0].factions} : null}} :
      {members:[{id:42,name:"Example",status:{state:"Hospital",until:1050}}]};
    return new Response(JSON.stringify(value), {status:200});
  };
  try {
    const result = await new TornApi("test-only").connect("");
    assert.equal(result.enemy,2);
    assert.equal(result.members.length,1);
    assert.equal(result.playerId,101);
    assert.equal(calls,4);
    activeWar = false;
    const waiting = await new TornApi("test-only").connect("");
    assert.equal(waiting.enemy,null);
    assert.deepEqual(waiting.members,[]);
    assert.equal(calls,7);
    const manual = await new TornApi("test-only").connect("2");
    assert.equal(manual.enemy,"2");
    assert.equal(manual.members.length,1);
    fail = true;
    await assert.rejects(new TornApi("test-only").connect(""), error => error.code === 2 && !error.message.includes("sensitive"));
  } finally { global.fetch = originalFetch; }
  const { watchScope, readWatches, savePreferences, clearPreferences } = await import("../src/preferences.mjs");
  const store = new Map();
  global.localStorage = {getItem:key=>store.get(key),setItem:(key,value)=>store.set(key,value),removeItem:key=>store.delete(key)};
  const scope = watchScope(101,2);
  savePreferences({interval:15,threshold:15,compact:false,scope,watches:new Set(["42"])});
  assert.deepEqual([...readWatches(scope)],["42"]);
  assert.equal(readWatches(watchScope(102,2)).size,0);
  clearPreferences();
  assert.equal(readWatches(scope).size,0);
  console.log("All countdown, sorting, API state and watchlist isolation checks passed.");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
