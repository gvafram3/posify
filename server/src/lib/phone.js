// Phone numbers as SMS and WhatsApp want them: country code first, digits only ("0244 123 456" -> "233244123456").
// Numbers with no country code are read as Ghana numbers. Returns null when it cannot be a phone number.
export function normalizePhone(input) {
  const raw = String(input ?? '').trim();
  if (!raw || /[a-z]/i.test(raw)) return null;
  const international = raw.startsWith('+') || raw.startsWith('00');
  let d = raw.replace(/\D/g, '');
  if (international) d = d.replace(/^00/, '');
  if (d.startsWith('2330')) d = `233${d.slice(4)}`; // "+233 (0)24..."
  if (d.startsWith('233')) return d.length === 12 ? d : null;
  if (international) return d.length >= 8 && d.length <= 15 ? d : null;
  if (/^0\d{9}$/.test(d)) return `233${d.slice(1)}`;
  if (/^[2-5]\d{8}$/.test(d)) return `233${d}`; // the first 0 is lost when a number passes through a spreadsheet
  return null;
}
