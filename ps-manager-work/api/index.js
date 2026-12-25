const appModule = require('../dist-server/server/index.js');
const app = appModule.default || appModule;

module.exports = (req, res) => {
  // Recover the original Express API path from the Vercel rewrite.
  const originalPath = req.query.__path;

  if (typeof originalPath !== 'string') {
    return res.status(400).json({
      message: 'Missing API path'
    });
  }

  const url = new URL(req.url, 'http://localhost');

  // Remove the internal routing parameter.
  url.searchParams.delete('__path');

  // Restore the original Express route.
  req.url = `/api/${originalPath}${url.search}`;

  return app(req, res);
};