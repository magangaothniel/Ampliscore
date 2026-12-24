import {createHash} from "node:crypto";

export function digestDay(now) {
  const parts = new Intl.DateTimeFormat("en-US",{
    timeZone:"America/Chicago",year:"numeric",month:"2-digit",day:"2-digit",
    weekday:"short",hour:"2-digit",hourCycle:"h23"
  }).formatToParts(now);
  const {weekday,year,month,day,hour}=Object.fromEntries(parts.map(p=>[p.type,p.value]));
  return weekday==="Mon" && hour==="08" ? [year,month,day].join("-") : null;
}

export function digestMessage(userId, day) {
  if (typeof userId !== "string" || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(userId) ||
      typeof day !== "string" || !/^\d{4}-\d\d-\d\d$/.test(day) ||
      new Date(day).getUTCDay() !== 1 || new Date(day).toISOString().slice(0,10) !== day) throw new Error("Invalid digest job");
  return {messageId:createHash("sha256").update(day+userId).digest("hex"),
    contentType:"application/json",body:{userId,day},timeToLive:12*60*60*1000};
}

// Approved source format only. Never accept student records or free-form extra fields.
export function kStateRows(feed) {
  if (!Array.isArray(feed) || !feed.length || feed.length>5000) throw new Error("Invalid batch size");
  const seen = new Set();
  return feed.map(row=>{
    const {code,title,term,counts}=row;
    if (typeof code !== "string" || typeof term !== "string" || Object.keys(row).some(k=>!["code","title","term","counts"].includes(k)) ||
        !/^[A-Z]{2,10} [0-9]{3,4}[A-Z]?$/.test(code) || typeof title!=="string" ||
        !title.trim() || title.length>160 || !/^(Spring|Summer|Fall) 20\d\d$/.test(term)) {
      throw new Error("Invalid public course");
    }
    const key = code + "/" + term;
    if (seen.has(key)) throw new Error("Duplicate course and term");
    seen.add(key);
    if (counts != null) {
      if (Object.keys(counts).sort().join(",")!=="A,B,C,D,F" ||
          Object.values(counts).some(n=>!Number.isSafeInteger(n)||n<0)) throw new Error("Expected aggregate grade counts");
      if (Object.values(counts).reduce((a,b)=>a+b,0)<10 || Object.values(counts).some(n=>n>0 && n<5)) {
        throw new Error("Small cell requires suppression");
      }
    }
    return {school:"Kansas State University",code,title:title.trim(),term,counts:counts??null};
  });
}
