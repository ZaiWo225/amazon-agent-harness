import assert from 'node:assert/strict';
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { loadAmazonRules, rulePrompt } from '../src/amazon-rules.mjs';
import { createListingWritingSkill } from '../src/listing-writing-skill.mjs';

test('bundled Amazon rules bind every operations entry and detect modified documents', async () => {
  const { byWorkflow, documents } = await loadAmazonRules();
  assert.deepEqual(Object.keys(byWorkflow), ['listing', 'competitors', 'keywords', 'advertising', 'images']);
  assert.equal((await createListingWritingSkill(byWorkflow.listing)).sha256, documents.writer.sha256);
  assert.match(rulePrompt('API contract', byWorkflow.advertising), /API contract[\s\S]*Amazon SP Ad Architecture/u);
  const temp = await mkdtemp(join(tmpdir(), 'amazon-rule-pin-'));
  try {
    await cp(new URL('../rules/amazon/', import.meta.url), temp, { recursive: true });
    await writeFile(join(temp, 'writer.md'), 'Modified');
    await assert.rejects(loadAmazonRules(new URL('./', pathToFileURL(temp + '/'))), /integrity check/);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
