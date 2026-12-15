import { startPlugin } from './host/lifecycle.js';

try {
  startPlugin();
} catch (err) {
  console.warn('[n8n-manager-folder] Failed to initialize hook cleanly:', err);
}
