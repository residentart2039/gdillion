// GDillion: confirms a Stripe payment for "Unlimited".
// Runs as a Netlify Function. Settings (Netlify > Site configuration > Environment variables):
//   STRIPE_SECRET_KEY  a Stripe *restricted* key that can only read Checkout Sessions, PaymentIntents and Charges
//   PAYMENT_LINK_ID    the plink_... id of your $3 Payment Link (so other Stripe sales can't unlock the game)
//   ALLOWED_ORIGIN     your site, like https://gdillion.netlify.app (optional but recommended)
// The game calls:  /verify?session_id=cs_live_...   or   /verify?email=someone@example.com

const STRIPE = 'https://api.stripe.com/v1';
const MIN_CENTS = 300;

const headers = () => ({
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
  'Access-Control-Allow-Origin': process.env.ALLOWED_ORIGIN || '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Vary': 'Origin',
});
const reply = (statusCode, body) => ({ statusCode, headers: headers(), body: JSON.stringify(body) });

async function stripe(path, params) {
  const url = `${STRIPE}${path}?${params}`;
  const r = await fetch(url, { headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}` } });
  if (!r.ok) {
    const err = new Error(`stripe ${r.status}`);
    err.status = r.status;
    throw err;
  }
  return r.json();
}

// 'ok', 'refunded', or 'unpaid'
function judge(s) {
  if (!s || s.status !== 'complete' || s.payment_status !== 'paid') return 'unpaid';
  if (s.currency !== 'usd' || (s.amount_total || 0) < MIN_CENTS) return 'unpaid';
  const link = process.env.PAYMENT_LINK_ID;
  if (link && s.payment_link !== link) return 'unpaid';
  const ch = s.payment_intent && typeof s.payment_intent === 'object' ? s.payment_intent.latest_charge : null;
  if (ch && typeof ch === 'object' && (ch.refunded || ch.amount_refunded > 0 || ch.disputed)) return 'refunded';
  return 'ok';
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: headers(), body: '' };
  if (event.httpMethod !== 'GET') return reply(405, { ok: false, reason: 'method' });
  if (!process.env.STRIPE_SECRET_KEY) return reply(500, { ok: false, reason: 'not_configured' });

  const q = event.queryStringParameters || {};
  try {
    if (q.session_id) {
      if (!/^cs_(live|test)_[A-Za-z0-9]{10,}$/.test(q.session_id)) return reply(200, { ok: false, reason: 'not_found' });
      let s;
      try {
        s = await stripe(`/checkout/sessions/${q.session_id}`, 'expand[]=payment_intent.latest_charge');
      } catch (e) {
        if (e.status === 404) return reply(200, { ok: false, reason: 'not_found' });
        throw e;
      }
      const v = judge(s);
      return reply(200, v === 'ok' ? { ok: true, session: s.id } : { ok: false, reason: v });
    }

    if (q.email) {
      const email = String(q.email).trim().slice(0, 254);
      if (!/^\S+@\S+\.\S+$/.test(email)) return reply(200, { ok: false, reason: 'not_found' });
      let refunded = false;
      for (const e of [...new Set([email, email.toLowerCase()])]) {
        const p = new URLSearchParams({ limit: '20', 'customer_details[email]': e });
        p.append('expand[]', 'data.payment_intent.latest_charge');
        if (process.env.PAYMENT_LINK_ID) p.set('payment_link', process.env.PAYMENT_LINK_ID);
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
  } catch (e) {
    return reply(502, { ok: false, reason: 'server' });
  }
};
