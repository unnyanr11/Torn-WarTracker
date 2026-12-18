const fs = require("node:fs");
const assert = require("node:assert/strict");
const path = require("node:path");
const html = fs.readFileSync(path.join(__dirname,"..","index.html"),"utf8");
const script = html.split("<script>")[1].split("</script>")[0];
new Function(script);
const core = script.slice(script.indexOf("function fmt("),script.indexOf("function escape("));
const data = script.slice(script.indexOf("function getList("),script.indexOf("async function connect("));
const {fmt,warFmt,priority,normalizeMembers,warsFrom} = new Function("now", core+data+"return {fmt,warFmt,priority,normalizeMembers,warsFrom}")(()=>1000);
for(const [seconds,expected] of [[1,"critical"],[15,"critical"],[16,"veryhigh"],[60,"veryhigh"],[61,"high"],[300,"high"],[301,"medium"],[900,"medium"],[901,"low"],[0,"critical"]]){
  assert.equal(priority({state:"Hospital",until:1000+seconds},1000).key,expected);
}
assert.equal(priority({state:"Okay"},1000).key,"ready");
assert.equal(priority({state:"Hospital"},1000).left,null);
assert.equal(priority({state:"Traveling"},1000).left,null);
assert.equal(priority({state:"Hospital",until:999},1000).label,"Check status");
assert.equal(fmt(3661),"01:01:01");
assert.equal(fmt(0),"00:00");
assert.equal(warFmt(3601),"01:00:01");
assert.deepEqual(normalizeMembers({members:[{id:42,name:"Example",level:19,status:{state:"Hospital",until:1050}}]}),[{id:"42",name:"Example",level:19,state:"Hospital",until:1050}]);
assert.equal(warsFrom({rankedwars:[{id:5,start:2000,end:0,factions:[{id:1,name:"Own",score:0},{id:2,name:"Enemy",score:0}]}]},1)[0].opponent,2);
console.log("All countdown and sample data checks passed.");
