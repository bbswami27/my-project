'use strict';
const assert = require('node:assert/strict');
const { resolveRecipient, validateMessage, normalizePhone } = require('./routing');
const alice = { id: 'alice', phoneVerified: true };
const bob = { id: 'bob', phoneVerified: true };
const carol = { id: 'carol', emailVerified: true };
const db = {
  getUser: id => ({ alice, bob, carol })[id] || null,
  findUserByPhone: phone => normalizePhone(phone) === '9876543210' ? bob : null,
  isBlocked: () => false
};
assert.equal(resolveRecipient(db, alice, {recipientId:'bob', recipientPhone:'+91 98765 43210'}).recipient.id,'bob');
assert.equal(resolveRecipient(db, alice, {recipientId:'carol', recipientPhone:'9876543210'}).error,'Recipient identity mismatch');
assert.equal(resolveRecipient(db, alice, {recipientId:'alice'}).error,'Cannot message yourself');
assert.equal(resolveRecipient(db, alice, {recipientId:'unknown'}).error,'Recipient not registered or verified');
assert.equal(validateMessage({id:'msg_12345678',text:'Hello'}),null);
assert.equal(validateMessage({id:'bad',text:'Hello'}),'Invalid message ID');
assert.equal(validateMessage({id:'msg_12345678',text:'   '}),'Empty message');
console.log('PASS: messaging routing tests');
