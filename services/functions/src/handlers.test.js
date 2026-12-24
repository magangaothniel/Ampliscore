import test from "node:test";
import assert from "node:assert/strict";
import {registerJobs} from "./handlers.js";

const id = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const course = {code:"CIS 100",title:"Example",term:"Fall 2026"};
function fixture() {
  const jobs = {}, messages = [], requests = [], closed = [];
  const register = (name, options) => { jobs[name] = options.handler; };
  const env = {DIGEST_SECRET:"fixture", SUPABASE_URL:"https://example.invalid"};
  const feed = [course];
  const responses = [];
  const file = () => Buffer.from(JSON.stringify(feed));
  const blob = {
    getProperties: async () => ({etag:"fixture", contentLength:file().length}),
    async downloadToBuffer(offset, size, options) {
      assert.deepEqual([offset,size,options.conditions.ifMatch],[0,file().length,"fixture"]);
      return file();
    },
  };
  registerJobs({
    app:{timer:register,serviceBusQueue:register}, env, now:()=>new Date("2027-01-04T14:00Z"),
    ServiceBusClient:class {
      createSender(name) {
        assert.equal(name,"weekly-digests");
        return {sendMessages:async batch=>messages.push(...batch),close:async()=>closed.push("sender")};
      }
      async close() { closed.push("bus"); }
    },
    BlobServiceClient:{fromConnectionString:()=>({getContainerClient:()=>({getBlobClient:()=>blob})})},
    fetch:async (url,init)=>{
      requests.push(JSON.parse(init.body));
      return responses.shift() ?? Response.json({}, {status:503});
    },
  });
  return {jobs,messages,requests,closed,env,feed,responses};
}

test("disabled timers stay idle, pagination advances and pause allows draining", async ()=>{
  const {jobs,messages,requests,closed,env,responses}=fixture();
  await jobs.weeklyFanOut();
  await jobs.importKState();
  assert.equal(requests.length,0);
  env.DIGEST_ENABLED="true";
  responses.push(Response.json({ids:[id(1),id(2)],next:id(2)}),Response.json({ids:[id(3)],next:null}));
  await jobs.weeklyFanOut();
  assert.equal(requests[1].cursor,id(2));
  assert.deepEqual(messages.map(m=>m.body.userId),[id(1),id(2),id(3)]);
  assert.deepEqual(closed,["sender","bus"]);
  env.DIGEST_FANOUT_PAUSED="true";
  await jobs.weeklyFanOut();
  assert.equal(requests.length,2);
  await assert.rejects(jobs.deliverDigest(messages[0].body),/request failed/);
  responses.push(Response.json({success:true}));
  await jobs.deliverDigest(messages[0].body);
  assert.deepEqual(requests[2],requests[3]);
  assert.equal(requests[3].action,"deliver");
});

test("a repeated cursor stops the producer and closes both clients", async ()=>{
  const {env,jobs,messages,responses,closed}=fixture();
  env.DIGEST_ENABLED="true";
  const page={ids:[id(1)],next:id(1)};
  responses.push(Response.json(page),Response.json(page));
  await assert.rejects(jobs.weeklyFanOut(),/Invalid profile/);
  assert.equal(messages.length,1);
  assert.deepEqual(closed,["sender","bus"]);
});

test("catalog rejects malformed or duplicate rows before any write and retries failed writes",async ()=>{
  const {jobs,env,feed,requests,responses}=fixture();
  env.KSTATE_IMPORT_ENABLED="true";
  feed.push(course);
  await assert.rejects(jobs.importKState(),/Duplicate/);
  feed.pop();
  feed[0]={...course,counts:{AB:10,C:5,D:0,F:0}};
  await assert.rejects(jobs.importKState(),/aggregate/);
  assert.equal(requests.length,0);
  feed[0]=course;
  await assert.rejects(jobs.importKState(),/write failed/);
  responses.push(new Response(null,{status:204}));
  await jobs.importKState();
  assert.deepEqual(requests[0],requests[1]);
  assert.deepEqual(requests[1],[{...course,school:"Kansas State University",counts:null}]);
});
