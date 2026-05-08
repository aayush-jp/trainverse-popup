// Trainverse — Recent Orders Proxy (Client Credentials Grant)
// Uses Shopify's newer Dev Dashboard auth: Client ID + Secret → short-lived token
// Token is cached in memory and auto-refreshed before expiry (24hr lifetime)
// Queries orders via GraphQL Admin API — never exposes credentials to the frontend

let cachedToken = null;
let tokenExpiresAt = 0;

async function getAccessToken() {
  // Return cached token if still valid (with 60s buffer)
  if (cachedToken && Date.now() < tokenExpiresAt - 60_000) return cachedToken;

  const shop         = process.env.SHOPIFY_SHOP;         // e.g. trainverse (no .myshopify.com)
  const clientId     = process.env.SHOPIFY_CLIENT_ID;
  const clientSecret = process.env.SHOPIFY_CLIENT_SECRET;

  const response = await fetch(
    `https://${shop}.myshopify.com/admin/oauth/access_token`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type:    'client_credentials',
        client_id:     clientId,
        client_secret: clientSecret,
      }),
    }
  );

  if (!response.ok) {
    throw new Error(`Shopify token request failed: ${response.status}`);
  }

  const { access_token, expires_in } = await response.json();
  cachedToken    = access_token;
  tokenExpiresAt = Date.now() + expires_in * 1000; // expires_in is always 86399 (24hrs)

  return cachedToken;
}

// GraphQL query — fetches last 10 paid orders with name + city + first product
const ORDERS_QUERY = `
  {
    orders(first: 10, sortKey: CREATED_AT, reverse: true, query: "financial_status:paid") {
      edges {
        node {
          createdAt
          lineItems(first: 1) {
            edges {
              node { title }
            }
          }
          shippingAddress { firstName city }
          billingAddress  { firstName city }
        }
      }
    }
  }
`;

function timeAgo(dateStr) {
  const mins = Math.floor((Date.now() - new Date(dateStr).getTime()) / 60_000);
  if (mins < 1)         return 'just now';
  if (mins < 60)        return `${mins} min ago`;
  if (mins < 1440)      return `${Math.floor(mins / 60)} hr ago`;
  return                       `${Math.floor(mins / 1440)}d ago`;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate');

  if (req.method === 'OPTIONS') return res.status(200).end();

  const shop = process.env.SHOPIFY_SHOP;

  if (!shop || !process.env.SHOPIFY_CLIENT_ID || !process.env.SHOPIFY_CLIENT_SECRET) {
    return res.status(500).json({ error: 'Missing environment variables.' });
  }

  try {
    const token = await getAccessToken();

    const gqlResponse = await fetch(
      `https://${shop}.myshopify.com/admin/api/2025-01/graphql.json`,
      {
        method: 'POST',
        headers: {
          'Content-Type':             'application/json',
          'X-Shopify-Access-Token':   token,
        },
        body: JSON.stringify({ query: ORDERS_QUERY }),
      }
    );

    if (!gqlResponse.ok) {
      return res.status(gqlResponse.status).json({ error: 'Shopify GraphQL error.' });
    }

    const { data, errors } = await gqlResponse.json();

    if (errors?.length) {
      return res.status(500).json({ error: errors[0].message });
    }

    const orders = data?.orders?.edges || [];

    const formatted = orders.map(({ node: order }) => {
      const addr      = order.shippingAddress || order.billingAddress || {};
      const firstName = (addr.firstName || 'Someone').trim();
      const city      = (addr.city      || 'India').trim();
      const product   = order.lineItems?.edges?.[0]?.node?.title || 'a Trainverse eBook';

      return {
        name:    firstName,
        city,
        product,
        time:    timeAgo(order.createdAt),
      };
    });

    return res.status(200).json({ orders: formatted });

  } catch (err) {
    console.error('Trainverse popup error:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
}
