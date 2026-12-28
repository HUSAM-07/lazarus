import test from "node:test";
import assert from "node:assert/strict";
import {rolldown} from "rolldown";
import {IcosahedronGeometry,Vector3} from "three";

const bundle=await rolldown({input:"src/world/rockSphere.ts"});
const {output}=await bundle.generate({format:"esm"});
await bundle.close();
const {rockSphere}=await import("data:text/javascript;base64,"+Buffer.from(output[0].code).toString("base64"));

test("indexed rock templates keep every triangle, winding and shared seam",()=>{
  const p=new Vector3(),q=new Vector3();
  for(const detail of [0,3,14,96]){
    const geo=rockSphere(detail),points=geo.getAttribute("position");
    const reference=new IcosahedronGeometry(1,detail).getAttribute("position");
    assert.equal(points.count,10*(detail+1)**2+2);
    assert.equal(geo.index.count,reference.count);
    const used=new Set();
    for(let i=0;i<geo.index.count;i++){
      const k=geo.index.getX(i);
      used.add(k);
      if(!(p.fromBufferAttribute(points,k).distanceTo(q.fromBufferAttribute(reference,i))<2e-7))
        assert.fail("triangle mismatch at "+i+" for detail "+detail);
    }
    assert.equal(used.size,points.count);
  }
});

test("deforming one shard leaves subsequent instances alone",()=>{
  const first=rockSphere(14);
  first.attributes.position.setXYZ(0,0,0,0);
  first.index.setX(0,9999);
  const next=rockSphere(14);
  assert.notEqual(next.index.getX(0),9999);
  assert.ok(new Vector3().fromBufferAttribute(next.attributes.position,0).length()>.99);
});
