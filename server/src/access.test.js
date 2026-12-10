import test from 'node:test';
import assert from 'node:assert/strict';
import {authenticate,visible} from './access.js';
import {stockTotals} from './stock.js';

async function request(token, facility, client=null, demo=true, body=undefined){
  const req={get:()=>token && `Bearer ${token}`,query:{facility_id:facility},body};
  let status=200;
  await authenticate(client,demo)(req,{status(code){status=code;return this},json(){}},()=>{});
  return {req,status};
}
test('anonymous, disabled demo and foreign facilities are denied',async()=>{
  assert.equal((await request()).status,401);
  assert.equal((await request('demo-network','',null,false)).status,403);
  assert.equal((await request('demo-F001','F002')).status,403);
  const {req,status}=await request('demo-F001','',null,true,{facility_id:'F001'});
  assert.equal(status,200);
  assert.equal(req.body.facility_id,'F001');
  assert.deepEqual(visible(req,[{facility_id:'F001'},{facility_id:'F002'}]),[{facility_id:'F001'}]);
  const broken={auth:{getUser:async()=>{throw new Error('down');}}};
  assert.equal((await request('tok','',broken,false)).status,503);
});
test('hosted verification uses protected claims',async()=>{
  const client={auth:{getUser:async()=>({data:{user:{app_metadata:{facility_id:'F002'},user_metadata:{network_admin:true}}}})}};
  assert.equal((await request('demo-network','F001',client)).status,403);
  assert.equal((await request('verified','F001',client)).status,403);
  assert.equal((await request('verified','F002',client)).status,200);
});
test('combine lots and exclude stock after its expiry day',()=>{
  const lots=['2026-12-07','2026-12-08','2026-12-09'].map(expiry_date=>({facility_id:'F001',medicine_id:'M001',quantity:13,expiry_date}));
  assert.equal(stockTotals(lots,'2026-12-08').get('F001::M001'),26);
});
