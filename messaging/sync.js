'use strict';

// Opt-in migration. No DROP, DELETE, or updates to existing messages.
const STATUS_MIGRATION = `
CREATE TABLE IF NOT EXISTS cp_message_receipts (
 message_id VARCHAR(100) PRIMARY KEY REFERENCES cp_messages(id),
 recipient_id VARCHAR(100) NOT NULL,
 delivered_at BIGINT,
 read_at BIGINT
);
CREATE INDEX IF NOT EXISTS cp_message_receipts_recipient_idx ON cp_message_receipts(recipient_id);
`;
function asRow(row) {
  return {id:row.id, chatId:row.chat_id, senderId:row.sender_id,
    recipientId:row.recipient_id, text:row.text, type:row.type,
    createdAt:Number(row.created_at), deliveredAt:row.delivered_at==null?null:Number(row.delivered_at),
    readAt:row.read_at==null?null:Number(row.read_at)};
}
function createMessageSync({pool,io}) {
  if (!pool || !io) throw new Error('Database and socket server required');
  async function list(userId,{after=0,limit=100}={}) {
    if (!userId) throw new Error('Authentication required');
    const safeLimit=Math.min(200,Math.max(1,Number(limit)||100));
    const cursor=Number(after);
    if (!Number.isSafeInteger(cursor)||cursor<0) throw new Error('Invalid cursor');
    const result=await pool.query(
      `SELECT m.*, r.delivered_at, r.read_at FROM cp_messages m
       LEFT JOIN cp_message_receipts r ON r.message_id=m.id
       WHERE (m.sender_id=$1 OR m.recipient_id=$1) AND m.created_at>$2
       ORDER BY m.created_at ASC,m.id ASC LIMIT $3`,
      [userId,cursor,safeLimit]);
    return result.rows.map(asRow);
  }
  async function mark(userId,messageId,status) {
    if (!userId || typeof messageId!=='string' || messageId.length>100) throw new Error('Invalid receipt');
    if (status!=='delivered' && status!=='read') throw new Error('Invalid status');
    const now=Date.now();
    const result=await pool.query(
      `INSERT INTO cp_message_receipts(message_id,recipient_id,delivered_at,read_at)
       SELECT id,recipient_id,$3::bigint,
         CASE WHEN $4::text='read' THEN $3::bigint ELSE NULL END
       FROM cp_messages WHERE id=$1 AND recipient_id=$2
       ON CONFLICT(message_id) DO UPDATE SET
         delivered_at=COALESCE(cp_message_receipts.delivered_at,EXCLUDED.delivered_at),
         read_at=COALESCE(cp_message_receipts.read_at,EXCLUDED.read_at)
       WHERE cp_message_receipts.recipient_id=$2
       RETURNING message_id,delivered_at,read_at`,
      [messageId,userId,now,status]);
    if (!result.rows.length) return {ok:false,code:'NOT_FOUND'};
    const sender=await pool.query('SELECT sender_id FROM cp_messages WHERE id=$1 AND recipient_id=$2',[messageId,userId]);
    const receipt={messageId,deliveredAt:result.rows[0].delivered_at,readAt:result.rows[0].read_at};
    if(sender.rows[0]) io.to('user_'+sender.rows[0].sender_id).emit('message_receipt',receipt);
    return {ok:true,...receipt};
  }
  return {list,mark};
}
module.exports={STATUS_MIGRATION,createMessageSync};
