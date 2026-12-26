import { handleRequest } from '../server.mjs';

export default async function handler(req, res) {
  const incoming = new URL(req.url || '/', `https://${req.headers.host || 'localhost'}`);
  const originalPath = incoming.searchParams.get('__vexusn_path');
  if (originalPath) {
    incoming.searchParams.delete('__vexusn_path');
    req.url = `${originalPath}${incoming.search}`;
  }
  return handleRequest(req, res);
}
