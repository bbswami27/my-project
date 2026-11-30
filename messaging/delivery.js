'use strict';
const { resolveRecipient, validateMessage } = require('./routing');
const { persistMessage } = require('./persistence');

// Explicitly opt-in adapter; never replaces live socket handlers automatically.
// Acknowledgement means persisted, not delivered or read.
function createMessageDelivery({ db, pool, io }) {
  if (!db || !io) throw new Error('Missing messaging dependencies');
  return async function send(sender, body) {
    const validationError = validateMessage(body);
    if (validationError) return { ok: false, code: 'INVALID_MESSAGE', error: validationError };
    const resolution = resolveRecipient(db, sender, body);
    if (resolution.error) return { ok: false, code: 'INVALID_RECIPIENT', error: resolution.error };
    const recipient = resolution.recipient;
    const message = {
      id: body.id, chatId: recipient.id, senderId: sender.id,
      senderName: sender.name || '', senderAvatar: sender.avatar || '',
      senderPhone: sender.phone || '', recipientId: recipient.id,
      recipientPhone: recipient.phone || '', text: body.text || '',
      type: 'text', createdAt: Date.now()
    };
    try {
      const result = await persistMessage(pool, message);
      if (result.duplicate) {
        // Retrieve canonical persisted message, never re-emit client-supplied changes.
        const saved = await pool.query(
          'SELECT * FROM cp_messages WHERE id = $1 AND sender_id = $2 AND recipient_id = $3',
          [message.id, sender.id, recipient.id]
        );
        if (!saved.rows?.length) throw new Error('Persisted message unavailable');
        const row = saved.rows[0];
        message.text = row.text;
        message.createdAt = Number(row.created_at);
        message.chatId = row.chat_id;
      }
      io.to('user_' + recipient.id).emit('receive_message', message);
      io.to('user_' + sender.id).emit('receive_message', message);
      return { ok: true, status: 'sent', messageId: message.id, duplicate: result.duplicate };
    } catch (error) {
      // Never acknowledge a failed database write as sent.
      return { ok: false, code: 'PERSISTENCE_FAILED', error: 'Message could not be saved' };
    }
  };
}
module.exports = { createMessageDelivery };
