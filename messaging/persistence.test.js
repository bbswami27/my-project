'use strict';
const assert = require('node:assert/strict');
const { persistMessage } = require('./persistence');
const msg = {id:'msg_12345678',senderId:'alice',recipientId:'bob',text:'hello'};
(async () => {
  let calls=0;
  const inserted = {query:async (sql, params)=>{calls++; assert.match(sql,/ON CONFLICT \(id\) DO NOTHING/);return {rowCount:1,rows:[{id:params[0]}]};}};
  assert.deepEqual(await persistMessage(inserted,msg),{saved:true,duplicate:false});
  assert.equal(calls,1);
  const duplicate={query:async sql=>sql.startsWith('INSERT')?{rowCount:0}:{rows:[{sender_id:'alice',recipient_id:'bob'}]}};
  assert.deepEqual(await persistMessage(duplicate,msg),{saved:true,duplicate:true});
  const conflict={query:async sql=>sql.startsWith('INSERT')?{rowCount:0}:{rows:[{sender_id:'mallory',recipient_id:'bob'}]}};
  await assert.rejects(persistMessage(conflict,msg),/Message ID conflict/);
  await assert.rejects(persistMessage({query:async()=>{throw new Error('DB unavailable')}},msg),/DB unavailable/);
  await assert.rejects(persistMessage(null,msg),/Durable message storage unavailable/);
  console.log('PASS: durable messaging persistence tests');
})().catch(e=>{console.error(e);process.exitCode=1});
