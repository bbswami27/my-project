'use strict';
const assert=require('node:assert/strict');
const {STATUS_MIGRATION,createMessageSync}=require('./sync');
assert.match(STATUS_MIGRATION,/CREATE TABLE IF NOT EXISTS cp_message_receipts/);
assert.doesNotMatch(STATUS_MIGRATION,/\b(?:DROP|DELETE|TRUNCATE)\b/i);
const calls=[],events=[];
const pool={query:async(sql,args)=>{
 calls.push({sql,args});
 if(sql.includes('SELECT m.*'))return {rows:[{id:'msg1',chat_id:'bob',sender_id:'alice',recipient_id:'bob',text:'hi',type:'text',created_at:10,delivered_at:null,read_at:null}]};
 if(sql.includes('INSERT INTO cp_message_receipts'))return {rows:[{message_id:'msg1',delivered_at:12,read_at:null}]};
 return {rows:[{sender_id:'alice'}]};
}};
const io={to:room=>({emit:(event,data)=>events.push({room,event,data})})};
(async()=>{
 const sync=createMessageSync({pool,io});
 const rows=await sync.list('bob',{after:0,limit:1000});
 assert.equal(rows[0].text,'hi');
 assert.equal(calls[0].args[2],200);
 assert.equal(calls[0].args[0],'bob');
 await assert.rejects(sync.list(null),/Authentication/);
 const ack=await sync.mark('bob','msg1','delivered');
 assert.equal(ack.ok,true);
 assert.equal(events[0].room,'user_alice');
 assert.equal(events[0].event,'message_receipt');
 assert.equal(calls[1].args[1],'bob');
 await assert.rejects(sync.mark('alice','msg1','invalid'),/Invalid status/);
 console.log('PASS: offline history and message receipt tests');
})().catch(e=>{console.error(e);process.exitCode=1});
