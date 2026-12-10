// For the host's health check: the Node process serves routes. It does not prove the database.
export const GET = () => new Response('OK', { status: 200, headers: { 'cache-control': 'no-store' } });
