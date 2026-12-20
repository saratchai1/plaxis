import { readFileSync } from 'node:fs';
import { validateDataset } from '../scripts/compare-geotechnical-results.mjs';

try {
  const [plan, output] = JSON.parse(readFileSync(0,'utf8'));
  validateDataset(plan,output);
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
