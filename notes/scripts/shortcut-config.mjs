import { readFileSync } from 'node:fs';
try {
  const { url } = JSON.parse(readFileSync('.data/hosting.json', 'utf8'));
  const { CAPTURE_TOKEN } = JSON.parse(readFileSync('.data/cloudflare-secrets.json', 'utf8'));
  console.log(`API address: ${url}/api/thoughts`);
  console.log(`Capture key: ${CAPTURE_TOKEN}`);
} catch {
  console.error('The local deployment configuration is missing. Use the authenticated /api/setup endpoint to retrieve your capture settings.');
  process.exit(1);
}
