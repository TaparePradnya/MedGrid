export function authenticate(client, allowDemo) {
  return async (req, res, next) => {
    const token = req.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
    if (!token) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    try {
      let claims;
      if (!client && allowDemo && /^demo-(network|F00[1-5])$/.test(token)) {
        claims = { network_admin: token === 'demo-network', facility_id: token.slice(5) };
      } else if (client) {
        const { data, error } = await client.auth.getUser(token);
        if (error || !data?.user) return res.status(401).json({ error: 'Invalid session.' });
        claims = data.user.app_metadata;
      }
      if (!claims || (claims.network_admin !== true && !claims.facility_id)) {
        return res.status(403).json({ error: 'No facility access assigned.' });
      }
      req.facility = claims.network_admin === true ? null : claims.facility_id;
      for (const id of [req.query.facility_id, req.body?.facility_id]) {
        if (req.facility && id && id !== req.facility) {
          return res.status(403).json({ error: 'Facility access denied.' });
        }
      }
      if (req.facility && req.body && Object.hasOwn(req.body, 'facility_id')) {
        req.body.facility_id = req.facility;
      }
      next();
    } catch {
      res.status(503).json({ error: 'Identity verification unavailable.' });
    }
  };
}

export function visible(req, rows) {
  return req.facility ? rows.filter((row) => row.facility_id === req.facility) : rows;
}
