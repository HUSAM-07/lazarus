// Run after building. With --live, also check what each crawler can fetch without cookies or JS.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const site="https://space.ihusam.tech";
const live=process.argv.includes("--live");
const agents=["facebookexternalhit/1.1", "Twitterbot/1.0", "LinkedInBot/1.0", "WhatsApp/2.24", "Slackbot-LinkExpanding 1.0", "Discordbot/2.0", "TelegramBot (like TwitterBot)", "Applebot/0.1"];
const jpg=readFileSync("dist/lazarus-orbit.jpg");
assert.ok(jpg.length<300_000);
assert.equal(jpg.readUInt16BE(0),0xffd8);
const sof=jpg.indexOf(Buffer.from([0xff,0xc0]));
assert.ok(sof>0,"baseline JPEG");
assert.equal(jpg.readUInt16BE(sof+5),630);
assert.equal(jpg.readUInt16BE(sof+7),1200);
function check(html,path){
  const tags=new Map();
  for(const [,name,value] of html.matchAll(/<(?:meta|link) (?:name|property|rel)="([^"]+)" (?:content|href)="([^"]+)"/g)){
    if(!/^(?:twitter:|og:|canonical$|description$|image_src$)/.test(name))continue;
    assert.ok(!tags.has(name),"duplicate "+name);
    tags.set(name,value);
  }
  const title=html.match(/<title>([^<]+)<\/title>/)?.[1];
  assert.ok(title?.includes("Lazarus") && tags.get("description")?.includes("Dubai"));
  for(const tag of ["og:title","twitter:title"])assert.equal(tags.get(tag),title);
  for(const tag of ["og:description","twitter:description"])assert.equal(tags.get(tag),tags.get("description"));
  for(const tag of ["canonical","og:url"])assert.equal(tags.get(tag),site+path);
  for(const tag of ["og:image","og:image:secure_url","twitter:image","image_src"])assert.equal(tags.get(tag),site+"/lazarus-orbit.jpg");
  assert.equal(tags.get("og:image:type"),"image/jpeg");
  assert.equal(tags.get("og:image:width"),"1200");
  assert.equal(tags.get("og:image:height"),"630");
  assert.ok(tags.get("og:image:alt")?.includes("pilot"));
  assert.equal(tags.get("twitter:image:alt"),tags.get("og:image:alt"));
  assert.equal(tags.get("twitter:card"),"summary_large_image");
}
for(const path of ["/","/play/"])check(readFileSync("dist"+path+"index.html","utf8"),path);
console.log("PASS both share cards, 1200×630 JPEG,",jpg.length,"bytes");
if(live)for(const agent of agents){
  await Promise.all(["/","/play/","/lazarus-orbit.jpg"].map(async path=>{
    const r=await fetch(site+path,{headers:{"User-Agent":agent},redirect:"error",signal:AbortSignal.timeout(22000)});
    assert.equal(r.status,200,agent+" "+path);
    if(path.endsWith(".jpg")){
      assert.equal(r.headers.get("content-type").split(";")[0],"image/jpeg");
      assert.ok(jpg.equals(Buffer.from(await r.arrayBuffer())),"served file differs from build");
    }else check(await r.text(),path);
  }));
  console.log("PASS",agent);
}
