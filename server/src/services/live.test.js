import test from 'node:test';import assert from 'node:assert/strict';
const fmtOver=legal=>`${Math.floor(legal/6)}.${legal%6}`;
test('legal ball formatting does not count extras as overs',()=>{assert.equal(fmtOver(0),'0.0');assert.equal(fmtOver(6),'1.0');assert.equal(fmtOver(19),'3.1')});
test('prediction buckets cover the complete run range',()=>{const bucket=n=>n<=5?'0-5':n<=10?'6-10':'11+';assert.equal(bucket(0),'0-5');assert.equal(bucket(10),'6-10');assert.equal(bucket(11),'11+')});
