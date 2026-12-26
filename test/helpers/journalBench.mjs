import { startBenchServer } from '../../scripts/lib/benchServer.mjs';
import { loadPlaywright } from '../../scripts/lib/load-playwright.mjs';

export async function withJournalBench(run) {
  const { chromium } = await loadPlaywright();
  const server = await startBenchServer();
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    await run(server, browser);
  } finally {
    try { await browser?.close(); } finally { await server.close(); }
  }
}

export function captureJournal(page, name) {
  if (process.env.SF_JOURNAL_IMAGE_OUTPUT) {
    return page.screenshot({ path: '.devshots/journal/' + name + '.png' });
  }
}
