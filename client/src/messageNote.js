// What to tell the cashier about the SMS / WhatsApp message for a credit sale or a payment (server: lib/messenger.js).
export function messageNote(m, name) {
  if (!m) return null; // messages are off for this shop
  if (m.status === 'queued') return { ok: true, text: m.receipt ? `SMS and WhatsApp receipt on the way to ${m.to}` : `SMS on the way to ${m.to}` };
  if (m.status === 'no-phone') return { ok: false, text: `No SMS sent: ${name} has no phone number` };
  if (m.status === 'bad-phone') return { ok: false, text: `No SMS sent: ${m.to} is not a valid phone number` };
  if (m.status === 'not-set-up') return { ok: false, text: 'No SMS sent: messages are not set up yet. Contact your provider' };
  return { ok: false, text: 'The SMS could not be sent' };
}
