const ICONS = ['folder', 'link', 'note', 'pin', 'phone', 'cart', 'music', 'play', 'star', 'heart', 'gear', 'home'];
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const sha = async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const rand = () => [...crypto.getRandomValues(new Uint8Array(8))].map((b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');

// Keep only known fields, so nothing unexpected is stored
function clean(s) {
  const str = (v, n) => String(v ?? '').slice(0, n);
  const items = (Array.isArray(s.items) ? s.items : []).slice(0, 200).map((x) => ({
    id: str(x.id, 12), p: str(x.p, 12), t: ['folder', 'link', 'note'].includes(x.t) ? x.t : 'note', n: str(x.n, 60), d: str(x.d, 600),
    u: /^https?:\/\//i.test(x.u) ? str(x.u, 300) : '', i: ICONS.includes(x.i) ? x.i : 'folder', c: /^#[0-9a-f]{6}$/i.test(x.c) ? x.c : '#5ee7ff',
  }));
  return { title: str(s.title, 60), r: Math.min(3, Math.max(0.2, Number(s.r) || 0.75)), items };
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url), p = url.pathname;
    try {
      if (p === '/api/space' && req.method === 'POST') {
        const fd = await req.formData(), marker = fd.get('marker'), mind = fd.get('mind'), space = fd.get('space');
        if (typeof marker === 'string' || typeof mind === 'string' || typeof space !== 'string' || marker.size > 2e6 || mind.size > 4e6 || space.length > 1e5) return json({ error: 'Invalid upload' }, 400);
        const id = rand(), key = crypto.randomUUID().replace(/-/g, '');
        await Promise.all([
          env.AR.put('s/' + id + '/marker.jpg', await marker.arrayBuffer(), { httpMetadata: { contentType: 'image/jpeg' } }),
          env.AR.put('s/' + id + '/target.mind', await mind.arrayBuffer()),
          env.AR.put('s/' + id + '/space.json', JSON.stringify(clean(JSON.parse(space)))),
          env.AR.put('s/' + id + '/key', await sha(key)),
        ]);
        return json({ id, key });
      }
      const m = p.match(/^\/api\/space\/([a-z0-9]{8})(?:\/(target\.mind|marker\.jpg))?$/);
      if (m) {
        const base = 's/' + m[1] + '/';
        if (req.method === 'PUT' && !m[2]) {
          const saved = await env.AR.get(base + 'key');
          if (!saved || (await saved.text()) !== (await sha(url.searchParams.get('key') || ''))) return json({ error: 'Invalid key' }, 403);
          const text = await req.text();
          if (text.length > 1e5) return json({ error: 'Too large' }, 400);
          await env.AR.put(base + 'space.json', JSON.stringify(clean(JSON.parse(text))));
          return json({ ok: true });
        }
        if (req.method === 'GET') {
          const obj = await env.AR.get(base + (m[2] || 'space.json'));
          if (!obj) return json({ error: 'Not found' }, 404);
          return new Response(obj.body, { headers: { 'Content-Type': m[2] === 'marker.jpg' ? 'image/jpeg' : m[2] ? 'application/octet-stream' : 'application/json', 'Cache-Control': m[2] ? 'public, max-age=3600' : 'no-store' } });
        }
      }
      if (p.startsWith('/api/')) return json({ error: 'Not found' }, 404);
      return env.ASSETS.fetch(p.startsWith('/s/') ? new Request(new URL('/', url), req) : req);
    } catch (e) {
      console.error(p, e.message);
      return json({ error: 'Server error' }, 500);
    }
  },
};
