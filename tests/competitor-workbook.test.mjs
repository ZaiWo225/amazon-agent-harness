import test from 'node:test';
import assert from 'node:assert/strict';
import { strFromU8, unzipSync } from 'fflate';
import { exportCompetitorWorkbook, readCompetitorWorkbook } from '../src/competitor-workbook.mjs';
import { competitorWorkbook } from './fixtures/competitor-workbook.mjs';

test('competitor data uses source worksheet rows and exports text without touching media or raw observations', () => {
  const book = readCompetitorWorkbook(competitorWorkbook(), 'UK', 'amazon.co.uk');
  const [source] = book.sources;
  assert.deepEqual(source.locator, { sheet: '竞品', row: 2 });
  assert.equal(source.unitPrice, 3);
  assert.match(source.evidence, /Pot, box of four/);
  assert.doesNotMatch(source.evidence, /DISPIMG/);
  const output = exportCompetitorWorkbook(book, {
    sources: book.sources, scope: { country: 'UK' }, competitors: [{
      asin: source.asin, remark: '=1+1', conclusion: '逐行对照结论',
    }], facts: [], findings: [], gaps: [],
  });
  const files = unzipSync(output);
  const sheet = strFromU8(files['xl/worksheets/sheet1.xml']);
  assert.match(sheet, /<c r="F2" t="inlineStr"><is><t xml:space="preserve">=1\+1<\/t>/u);
  assert.match(sheet, /逐行对照结论/u);
  assert.match(sheet, /<f>_xlfn.DISPIMG/u);
  assert.deepEqual([...files['xl/media/image1.png']], [1, 2, 3]);
  assert.match(strFromU8(files['xl/workbook.xml']), /name="分析汇总"/u);
  assert.deepEqual(readCompetitorWorkbook(output, 'UK', 'amazon.co.uk').sources, [source]);
});

test('competitor workbook rejects wrong currency, duplicates and non-workbooks', () => {
  assert.throws(() => readCompetitorWorkbook(competitorWorkbook(), 'DE', 'amazon.de'), /币种/);
  assert.throws(() => readCompetitorWorkbook(competitorWorkbook(['B0SYNTH001', 'B0SYNTH001']), 'UK', 'amazon.co.uk'), /重复/);
  assert.throws(() => readCompetitorWorkbook(Buffer.from('not a workbook'), 'UK', 'amazon.co.uk'), /无法读取/);
});
