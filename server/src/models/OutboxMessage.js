import mongoose from 'mongoose';
import { tenantPlugin } from '../lib/tenant.js';

// SMS and WhatsApp messages about credit sales, waiting to go or already sent (lib/messenger.js). Written before
// sending, so a slow or failing provider never holds up the till and a restart does not lose a message.
const schema = new mongoose.Schema(
  {
    channel: { type: String, enum: ['sms', 'whatsapp'], required: true },
    kind: { type: String, enum: ['credit-sale', 'payment', 'receipt'], required: true },
    to: { type: String, required: true, maxlength: 20 },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer' },
    customerName: String,
    text: String, // SMS wording
    sales: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Sale' }], // receipts to attach (WhatsApp)
    amount: Number,
    paidAt: Date,
    status: { type: String, enum: ['pending', 'sending', 'sent', 'failed'], default: 'pending' },
    attempts: { type: Number, default: 0 },
    nextAttemptAt: { type: Date, default: () => new Date() },
    error: { type: String, maxlength: 300 },
    providerId: String,
  },
  { timestamps: true },
);

schema.index({ status: 1, nextAttemptAt: 1 });
schema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 86_400 }); // phone numbers and purchases are not kept for ever

schema.plugin(tenantPlugin); // every record belongs to one shop (lib/tenant.js)

export default mongoose.model('OutboxMessage', schema);
