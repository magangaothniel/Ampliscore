import test from "node:test";
import assert from "node:assert/strict";
import mod from "../dist/features.js";
test("prediction, search and moderation honor feature flags and return the expected shape",async t=>{
  process.env.AMPLISCORE_INTERNAL_KEY = "fixture";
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
    {categoriesAnalysis:[0,2,4,0].map(severity=>({severity}))} : {value:[{name:"Demo"}]}));
  assert.deepEqual(await call("moderate",{text:"demo"}),{severity:4});
  assert.deepEqual(await call("search",{query:"de",mode:"search"}),{suggestions:["Demo"]});
});
