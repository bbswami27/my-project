'use strict';

// Pure routing rules for the isolated messaging rebuild.
// This module never mutates stored messages or account records.
function normalizePhone(value) {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : '';
}
function resolveRecipient(db, sender, body) {
  if (!sender || !body || typeof body !== 'object') return { error: 'Invalid sender or message' };
  const byId = body.recipientId ? db.getUser(body.recipientId) : null;
  const phone = normalizePhone(body.recipientPhone);
  const byPhone = phone ? db.findUserByPhone(body.recipientPhone) : null;
  // Never silently send to a different account if both identifiers disagree.
  if (byId && byPhone && String(byId.id) !== String(byPhone.id)) {
    return { error: 'Recipient identity mismatch' };
  }
  const recipient = byId || byPhone;
  if (!recipient || !(recipient.phoneVerified || recipient.emailVerified)) {
    return { error: 'Recipient not registered or verified' };
  }
  if (String(recipient.id) === String(sender.id)) return { error: 'Cannot message yourself' };
  if (db.isBlocked(sender.id, recipient.id)) return { error: 'Messaging blocked' };
  return { recipient };
}
function validateMessage(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return 'Invalid message';
  if (typeof body.id !== 'string' || !/^[a-zA-Z0-9_-]{8,120}$/.test(body.id)) return 'Invalid message ID';
  if (typeof body.text !== 'string' || body.text.length > 10000) return 'Invalid message text';
  if (!body.text.trim() && !body.mediaUrl) return 'Empty message';
  return null;
}
module.exports = { normalizePhone, resolveRecipient, validateMessage };
