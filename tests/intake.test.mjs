import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeStyle,treatments} from '../src/config/styles.ts';
import {moderate} from '../src/lib/project-intake.ts';
test('legacy ink resolves to a current preset',()=>assert.ok(Object.hasOwn(treatments,normalizeStyle('tolkien-ink'))));
test('moderation requires an explicit clean verdict',async t=>{
 const stub=t.mock.method(globalThis,'fetch');
 for(const [results,expected] of [[[],false],[[{}],false],[[{flagged:true}],false],[[{flagged:false}],true]]){
 stub.mock.mockImplementation(async()=>Response.json({results}));
 assert.equal(await moderate('test','test','a mountain'),expected);
 }
});
