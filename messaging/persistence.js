'use strict';

// Isolated rebuild: never acknowledge a message as saved before durable storage
// confirms it. No existing tables are dropped or altered.
async function persistMessage(pool, message) {
  if (!pool || typeof pool.query !== 'function') throw new Error('Durable message storage unavailable');
  if (!message || !message.id || !message.senderId || !message.recipientId) throw new Error('Invalid message');
  const result = await pool.query(
    `INSERT INTO cp_messages (id, chat_id, sender_id, sender_name, sender_avatar, sender_phone, recipient_id, recipient_phone, text, type, media_url, file_size, file_name, reactions, quote, edited, is_deleted, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
     ON CONFLICT (id) DO NOTHING RETURNING id`,
    [message.id, message.chatId || message.recipientId, message.senderId,
      message.senderName || '', message.senderAvatar || '', message.senderPhone || '',
      message.recipientId, message.recipientPhone || '', message.text || '',
      message.type || 'text', message.mediaUrl || null, message.fileSize || null,
      message.fileName || null, JSON.stringify(message.reactions || []),
      message.quote ? JSON.stringify(message.quote) : null, !!message.edited,
      !!message.isDeleted, message.createdAt || Date.now()]
  );
  if (result.rowCount === 1) return { saved: true, duplicate: false };
  // Duplicate IDs are only valid for the original sender/recipient pair.
  const existing = await pool.query(
    'SELECT sender_id, recipient_id FROM cp_messages WHERE id = $1', [message.id]
  );
  const prior = existing.rows?.[0];
  if (!prior || String(prior.sender_id) !== String(message.senderId) ||
      String(prior.recipient_id) !== String(message.recipientId)) {
    throw new Error('Message ID conflict');
  }
  return { saved: true, duplicate: true };
}
module.exports = { persistMessage };
