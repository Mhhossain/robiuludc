const { put, del } = require('@vercel/blob');

module.exports.config = {
  api: {
    bodyParser: false
  }
};

async function readRawBody(req) {
  if (Buffer.isBuffer(req.body)) return req.body;
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks);
}

module.exports = async function handler(req, res) {
  try {
    if (req.method === 'POST') {
      const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const rawFilename = urlObj.searchParams.get('filename') || `document_${Date.now()}.pdf`;
      const ttlDays = Number(urlObj.searchParams.get('ttlDays')) === 60 ? 60 : 30;
      const maxMb = Number(urlObj.searchParams.get('maxMb')) === 1 ? 1 : 2;
      const maxBytes = maxMb * 1024 * 1024;

      const fileBuffer = await readRawBody(req);

      if (!fileBuffer || fileBuffer.length === 0) {
        return res.status(400).json({ error: 'খালি ফাইল আপলোড করা যাবে না।' });
      }

      if (fileBuffer.length > maxBytes) {
        return res.status(413).json({
          error: `ফাইলের সাইজ সর্বোচ্চ ${maxMb} এমবি হতে পারবে।`
        });
      }

      const headerStr = fileBuffer.subarray(0, 1024).toString('latin1');
      if (!headerStr.includes('%PDF-')) {
        return res.status(400).json({ error: 'শুধুমাত্র বৈধ PDF ফাইল আপলোড করা যাবে।' });
      }

      const safeName = rawFilename.replace(/[^a-zA-Z0-9._-]/g, '_');
      const blob = await put(`udc-pdfs/${safeName}`, fileBuffer, {
        access: 'public',
        contentType: 'application/pdf',
        addRandomSuffix: true
      });

      const uploadedAt = Date.now();
      const expiresAt = uploadedAt + ttlDays * 24 * 60 * 60 * 1000;

      return res.status(200).json({
        url: blob.url,
        pathname: blob.pathname,
        uploadedAt,
        expiresAt,
        ttlDays
      });
    }

    if (req.method === 'DELETE') {
      const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const targetUrl = urlObj.searchParams.get('url');
      if (!targetUrl) {
        return res.status(400).json({ error: 'ফাইল URL পাওয়া যায়নি।' });
      }
      await del(targetUrl);
      return res.status(200).json({ deleted: true });
    }

    res.setHeader('Allow', ['POST', 'DELETE']);
    return res.status(405).json({ error: 'Method Not Allowed' });
  } catch (err) {
    return res.status(500).json({
      error: err && err.message ? err.message : 'সার্ভারে PDF প্রসেস করতে সমস্যা হয়েছে।'
    });
  }
};
