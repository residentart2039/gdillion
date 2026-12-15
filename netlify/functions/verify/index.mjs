// Confirms a Stripe payment for the $5 Unlimited pass.
// Environment variables (Netlify > Site configuration > Environment variables):
//   STRIPE_SECRET_KEY  a Stripe restricted key with Read on Checkout Sessions, Payment Intents, Charges and Refunds
//   PAYMENT_LINK_ID    the plink_... id of the $5 Payment Link, so other Stripe sales can't unlock the game
//   ALLOWED_ORIGIN     optional, your site such as https://gdillion.com
// The game calls /api/verify?session_id=cs_...  or  /api/verify?email=someone@example.com

export const config = { path: '/api/verify' };

const STRIPE = 'https://api.stripe.com/v1';
const MIN_CENTS = 500;
const SESSION_RE = /^cs_(live|test)_[A-Za-z0-9]{10,}$/;
const env = (k) => (globalThis.Netlify?.env?.get?.(k)) ?? process.env[k];

const headers = () => ({
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
  'Access-Control-Allow-Origin': env('ALLOWED_ORIGIN') || '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Vary': 'Origin',
});
const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: headers() });

async function stripe(path, params) {
  const r = await fetch(`${STRIPE}${path}?${params}`, { headers: { Authorization: `Bearer ${env('STRIPE_SECRET_KEY')}` } });
  if (!r.ok) { const e = new Error(`stripe ${r.status}`); e.status = r.status; throw e; }
  return r.json();
}

// 'ok', 'refunded' or 'unpaid'
function judge(s) {
  if (!s || s.status !== 'complete' || s.payment_status !== 'paid') return 'unpaid';
  if (s.currency !== 'usd' || (s.amount_total || 0) < MIN_CENTS) return 'unpaid';
  const link = env('PAYMENT_LINK_ID');
  if (link && s.payment_link !== link) return 'unpaid';
  const ch = s.payment_intent && typeof s.payment_intent === 'object' ? s.payment_intent.latest_charge : null;
  if (ch && typeof ch === 'object' && (ch.refunded || ch.amount_refunded > 0 || ch.disputed)) return 'refunded';
  return 'ok';
}

export default async function verify(request) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers() });
  if (request.method !== 'GET') return reply(405, { ok: false, reason: 'method' });
  if (!env('STRIPE_SECRET_KEY')) return reply(500, { ok: false, reason: 'not_configured' });
  const q = new URL(request.url).searchParams;
  try {
    const sid = q.get('session_id');
    if (sid) {
      if (!SESSION_RE.test(sid)) return reply(200, { ok: false, reason: 'not_found' });
      let s;
      try { s = await stripe(`/checkout/sessions/${sid}`, 'expand[]=payment_intent.latest_charge'); }
      catch (e) { if (e.status === 404) return reply(200, { ok: false, reason: 'not_found' }); throw e; }
      const v = judge(s);
      return reply(200, v === 'ok' ? { ok: true, session: s.id } : { ok: false, reason: v });
    }
    const raw = q.get('email');
    if (raw) {
      const email = String(raw).trim().slice(0, 254);
      if (!/^\S+@\S+\.\S+$/.test(email)) return reply(200, { ok: false, reason: 'not_found' });
      let refunded = false;
      for (const e of [...new Set([email, email.toLowerCase()])]) {
        const p = new URLSearchParams({ limit: '20', 'customer_details[email]': e });
        p.append('expand[]', 'data.payment_intent.latest_charge');
        if (env('PAYMENT_LINK_ID')) p.set('payment_link', env('PAYMENT_LINK_ID'));
        const list = await stripe('/checkout/sessions', p.toString());
        for (const s of list.data || []) {
          const v = judge(s);
          if (v === 'ok') return reply(200, { ok: true, session: s.id });
          if (v === 'refunded') refunded = true;
        }
      }
      return reply(200, { ok: false, reason: refunded ? 'refunded' : 'not_found' });
    }
    return reply(400, { ok: false, reason: 'bad_request' });
  } catch {
    return reply(502, { ok: false, reason: 'server' });
  }
}
