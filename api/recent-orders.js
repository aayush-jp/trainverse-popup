// Trainverse — Recent Orders Proxy
// Deployed on Vercel (free). Fetches last 10 orders from Shopify Admin API
// and returns only: first name, city, product title, time ago.
// Your secret API token never leaves this server-side function.

export default async function handler(req, res) {
  // Allow requests from your Shopify storefront
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate'); // cache 60s

  if (req.method === 'OPTIONS') return res.status(200).end();

  const shop  = process.env.SHOPIFY_STORE_URL;   // e.g. trainverse.myshopify.com
  const token = process.env.SHOPIFY_ADMIN_TOKEN;  // Admin API access token

  if (!shop || !token) {
    return res.status(500).json({ error: 'Missing environment variables.' });
  }

  try {
    const response = await fetch(
      `https://${shop}/admin/api/2024-01/orders.json` +
      `?status=any&limit=10&fields=created_at,line_items,shipping_address,billing_address`,
      {
        headers: {
          'X-Shopify-Access-Token': token,
          'Content-Type': 'application/json',
        },
      }
    );

    if (!response.ok) {
      return res.status(response.status).json({ error: 'Shopify API error.' });
    }

    const data   = await response.json();
    const orders = data.orders || [];

    const formatted = orders.map(order => {
      const addr      = order.shipping_address || order.billing_address || {};
      const firstName = (addr.first_name || 'Someone').trim();
      const city      = (addr.city || 'India').trim();
      const product   = order.line_items?.[0]?.title || 'a Trainverse eBook';

      // Human-readable time
      const mins = Math.floor((Date.now() - new Date(order.created_at).getTime()) / 60000);
      let time;
      if (mins < 1)         time = 'just now';
      else if (mins < 60)   time = `${mins} min ago`;
      else if (mins < 1440) time = `${Math.floor(mins / 60)} hr ago`;
      else                  time = `${Math.floor(mins / 1440)}d ago`;

      return { name: firstName, city, product, time };
    });

    return res.status(200).json({ orders: formatted });

  } catch (err) {
    console.error('Trainverse popup error:', err);
    return res.status(500).json({ error: 'Internal server error.' });
  }
}
