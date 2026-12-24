import test from "node:test";
import assert from "node:assert/strict";
import mod from "../dist/features.js";
test("prediction, search and moderation honor feature flags and return the expected shape",async t=>{
  process.env.AMPLISCORE_INTERNAL_KEY = "fixture";
  process.env.AZURE_SAFETY_ENDPOINT = "https://safety.example.invalid";
  process.env.AZURE_SEARCH_ENDPOINT = "https://search.example.invalid";
  process.env.AZURE_REDIS_ENABLED = "false";
  process.env.AZURE_PREDICT_ENABLED = "false";
  let handler;
  mod.mountFeatures({post:(_,fn)=>{handler=fn;}},{chat:{completions:{create:async options=>{
    assert.equal(options.model,"gpt-5-4-mini");
    return {choices:[{message:{content:"Estimate"}}]};
  }}}},async()=>"fixture");
  async function call(feature,body={},key="fixture"){
    let value;
    await handler({params:{feature},get:()=>key,body},{sendStatus:s=>{value=s},json:v=>{value=v}});
    return value;
  }
  assert.equal(await call("predict"),404);
  process.env.AZURE_PREDICT_ENABLED="true";
  assert.deepEqual(await call("predict",{input:"Demo"}),{text:"Estimate"});
  process.env.AZURE_SAFETY_ENABLED="true";
  process.env.AZURE_SEARCH_ENABLED="true";
  t.mock.method(globalThis,"fetch",async url=>Response.json(url.includes("contentsafety") ?
    {categoriesAnalysis:[0,2,4,0].map((severity,i)=>({severity,category:["Hate","SelfHarm","Sexual","Violence"][i]}))} : {value:[{name:"Demo"}]}));
  assert.deepEqual(await call("moderate",{text:"demo"}),{severity:4});
  assert.deepEqual(await call("search",{query:"de",mode:"search"}),{suggestions:["Demo"]});
});

test("disabled features skip Redis and search handles throttling, stale cache and outages", async t => {
  Object.assign(process.env, {
    AMPLISCORE_INTERNAL_KEY: "fixture", AZURE_SEARCH_ENABLED: "false",
    AZURE_SEARCH_ENDPOINT: "https://search.example.invalid", AZURE_SAFETY_ENABLED: "true",
    AZURE_SAFETY_ENDPOINT: "https://safety.example.invalid",
  });
  let handler, count = 1, requests = 0, reads = 0, offline = false;
  const entries = new Map();
  const store = {
    async eval(script, keys, key) {
      assert.equal(keys, 1);
      assert.match(key, /^rate:(search|moderate):[a-f0-9]{64}$/);
      if (offline) throw Error("offline");
      return count;
    },
    async get(key) {
      if (offline) throw Error("offline");
      return entries.get(key);
    },
    async set(key, value, unit, ttl) {
      if (offline) throw Error("offline");
      assert.deepEqual([unit, ttl], ["EX", 300]);
      entries.set(key, value);
    },
  };
  mod.mountFeatures({ post: (_, fn) => { handler = fn; } }, {}, async () => "student",
    () => { reads++; return store; });
  t.mock.method(globalThis, "fetch", async (url, init) => {
    requests++;
    const data = JSON.parse(init.body);
    if (url.includes("contentsafety")) {
      return Response.json({ categoriesAnalysis: Array(4).fill({category:"Hate",severity:0}) });
    }
    if (url.includes("/autocomplete?")) {
      assert.equal(data.suggesterName, "names");
      return Response.json({value:[{text:"Ada"}]});
    }
    return Response.json({value:[{name:"Ada Example"}]});
  });
  async function call(mode, feature = "search") {
    let result;
    const send = value => { result = value; };
    await handler({ params:{feature}, get:()=>"fixture", body:{mode, query:"Ad", text:"sample"} },
      {json:send, sendStatus:send});
    return result;
  }
  assert.equal(await call("search"), 404);
  assert.equal(reads, 0);
  process.env.AZURE_SEARCH_ENABLED = "true";
  count = 91;
  assert.equal(await call("search"), 429);
  assert.equal(requests, 0);
  count = 90;
  assert.deepEqual(await call("autocomplete"), {suggestions:["Ada"]});
  assert.deepEqual(await call("autocomplete"), {suggestions:["Ada"]});
  assert.equal(requests, 1);
  entries.set(entries.keys().next().value, "bad cache");
  assert.deepEqual(await call("autocomplete"), {suggestions:["Ada"]});
  assert.deepEqual(await call("search"), {suggestions:["Ada Example"]});
  assert.equal(requests, 3);
  offline = true;
  assert.deepEqual(await call("search"), {suggestions:["Ada Example"]});
  assert.equal(await call(null, "moderate"), 503);
  assert.equal(requests, 5);
});
