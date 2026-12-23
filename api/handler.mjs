import { handleRequest } from '../production/server.mjs';

export default async function vexusnHandler(req, res) {
  // Preserve the original route across Vercel's catch-all rewrite.
  const rewritten = new URL(req.url || '/', 'https://vexusn.invalid');
  const originalPath = rewritten.searchParams.get('__vexusn_path');
  if (originalPath) {
    rewritten.searchParams.delete('__vexusn_path');
    req.url = originalPath + (rewritten.search || '');
  }
  return handleRequest(req, res);
}

export const config = { api: { bodyParser: false } };
