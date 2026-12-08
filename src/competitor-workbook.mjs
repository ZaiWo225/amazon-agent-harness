import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { posix } from 'node:path';
import { ListingContextError } from './listing-context.mjs';

export const workbookLimit = 16 * 1024 * 1024;
const sheetNs = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const officeRel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const xmlSpace = 'http://www.w3.org/XML/1998/namespace';
const fail = message => { throw new ListingContextError(message); };
const elements = (parent, name) => Array.from(parent?.childNodes ?? []).filter(node => node.localName === name);
const first = (parent, name) => elements(parent, name)[0];
const norm = value => value.normalize('NFKC').toLowerCase().replace(/\s+/gu, '');
const asinPattern = /^[A-Z0-9]{10}$/u;

function xml(data) {
  if (!data) fail('Excel 缺少必须的工作簿数据。');
  const source = strFromU8(data);
  if (/<!DOCTYPE|<!ENTITY/iu.test(source)) fail('Excel 包含不支持的 XML 声明。');
  return new DOMParser({ onError: () => { throw new Error('Invalid XML'); } })
    .parseFromString(source, 'application/xml');
}

function loadFiles(buffer) {
  let count = 0;
  let total = 0;
  try {
    return unzipSync(buffer, { filter(file) {
      total += file.originalSize;
      if (++count > 1500 || total > 64 * 1024 * 1024) throw new Error('Workbook exceeds expanded size limit');
      if (file.name.split('/').some(part => ['..', '__proto__', 'prototype', 'constructor'].includes(part))) {
        throw new Error('Invalid package path');
      }
      return true;
    } });
  } catch { fail('无法读取此 Excel。请上传正常、未加密的 .xlsx 工作簿。'); }
}

function valueOf(cell, strings) {
  if (first(cell, 'f')) return '';
  if (cell.getAttribute('t') === 'inlineStr') return richText(first(cell, 'is'));
  const raw = first(cell, 'v')?.textContent ?? '';
  if (cell.getAttribute('t') === 's') return strings[Number(raw)] ?? '';
  return raw;
}

function richText(node) {
  return Array.from(node?.childNodes ?? []).map(child => {
    if (child.localName === 't') return child.textContent;
    if (child.localName === 'r') return first(child, 't')?.textContent ?? '';
    return '';
  }).join('');
}

function displayValue(header, value, use1904Dates) {
  if (!/^(?:上架时间|上架日期|listingdate|datefirstavailable)$/u.test(norm(header)) ||
    !/^\d{1,5}(?:\.\d+)?$/u.test(value)) return value;
  const origin = Date.UTC(use1904Dates ? 1904 : 1899, use1904Dates ? 0 : 11, use1904Dates ? 1 : 30);
  return new Date(origin + Number(value) * 86_400_000).toISOString().slice(0, 10);
}

export function readCompetitorWorkbook(buffer, country, host) {
  if (!host || !buffer.length || buffer.length > workbookLimit) fail('请选择 16 MB 以内的 .xlsx 竞品数据文件。');
  try {
    const files = loadFiles(buffer);
    const book = xml(files['xl/workbook.xml']);
    const use1904Dates = ['1', 'true'].includes(first(book.documentElement, 'workbookPr')?.getAttribute('date1904'));
    const relationships = xml(files['xl/_rels/workbook.xml.rels']);
    const strings = files['xl/sharedStrings.xml']
      ? elements(xml(files['xl/sharedStrings.xml']).documentElement, 'si').map(richText) : [];
    const sheetList = first(book.documentElement, 'sheets');
    const sources = [];
    const sheets = [];
    const seen = new Set();
    for (const sheet of elements(sheetList, 'sheet')) {
      const id = sheet.getAttributeNS(officeRel, 'id');
      const rel = elements(relationships.documentElement, 'Relationship').find(item => item.getAttribute('Id') === id);
      if (!rel?.getAttribute('Type').endsWith('/worksheet') || rel.getAttribute('TargetMode') === 'External') continue;
      const target = rel.getAttribute('Target');
      const path = posix.normalize(target.startsWith('/') ? target.slice(1) : 'xl/' + target);
      if (/^xl\/worksheets\/amazon-analysis-\d+\.xml$/u.test(path)) continue;
      const doc = xml(files[path]);
      const data = first(doc.documentElement, 'sheetData');
      const rows = elements(data, 'row').map(row => ({
        row,
        index: Number(row.getAttribute('r')),
        columns: elements(row, 'c').map(cell => ({
          column: cell.getAttribute('r').match(/^[A-Z]{1,3}/u)?.[0],
          value: valueOf(cell, strings).trim(),
        })).filter(entry => entry.column && entry.value),
      }));
      const header = rows.find(row => row.columns.some(entry => norm(entry.value) === 'asin'));
      if (!header) continue;
      const columns = new Map(header.columns.map(entry => [norm(entry.value), entry.column]));
      const currencyColumn = header.columns.find(item => /^(?:售价|价格|price)/iu.test(norm(item.value)));
      const sheetName = sheet.getAttribute('name');
      const work = { doc, path, header, columns, entries: [] };
      for (const entry of rows.filter(row => row.index > header.index)) {
        const fields = new Map(entry.columns.map(item => [item.column, item.value]));
        const asin = fields.get(columns.get('asin'))?.toUpperCase();
        if (!asin) continue;
        if (!asinPattern.test(asin) || seen.has(asin)) fail(`「${sheetName}」第 ${entry.index} 行的 ASIN 无效或重复。`);
        const priceHeader = currencyColumn?.value ?? '';
        const rawPrice = fields.get(currencyColumn?.column) ?? '';
        if ((country === 'UK' && /€|EUR/iu.test(priceHeader + rawPrice)) ||
          (country !== 'UK' && /£|GBP/iu.test(priceHeader + rawPrice))) fail('Excel 价格列的币种与当前站点不匹配。');
        const reference = fields.get(columns.get('参考链接') ?? columns.get('链接'));
        const referenceHost = reference?.match(/^https?:\/\/(?:www\.)?(amazon\.(?:co\.uk|de|fr|it|es))\//iu)?.[1].toLowerCase();
        if (referenceHost && referenceHost !== host) fail(`「${sheetName}」第 ${entry.index} 行的参考站点与当前站点不匹配。`);
        const priceText = rawPrice.replace(/[£€\s]/gu, '').replace(',', '.');
        const price = /^\d+(?:\.\d+)?$/u.test(priceText) && Number.isFinite(Number(priceText)) ? Number(priceText) : null;
        const count = fields.get(columns.get('竞品数量') ?? columns.get('包装数量') ?? columns.get('包装件数'));
        const quantity = /^[1-9]\d{0,5}$/u.test(count ?? '') ? Number(count) : null;
        const lines = header.columns.flatMap(({ column, value }) => {
          if (['asin', '图片', '参考链接', '链接', '结论', '备注'].includes(norm(value))) return [];
          const field = fields.get(column);
          return field ? [value.replace(/\s+/gu, ' ') + '：' + displayValue(value, field, use1904Dates)] : [];
        });
        if (!lines.length) fail(`「${sheetName}」第 ${entry.index} 行缺少竞品数据。`);
        const evidence = lines.join('\n');
        if (evidence.length > 6000 || sources.length >= 40) fail('单次支持 40 条竞品，每条数据最多 6000 字符。');
        seen.add(asin);
        work.entries.push({ ...entry, asin });
        sources.push({ asin, evidence, url: `https://www.${host}/dp/${asin}`, price, quantity,
          unitPrice: price !== null && quantity ? Number((price / quantity).toFixed(4)) : null,
          locator: { sheet: sheetName, row: entry.index },
          metrics: { brand: fields.get(columns.get('品牌')), rating: fields.get(columns.get('星级')),
            reviews: fields.get(columns.get('评论数')), bsr: fields.get(columns.get('小类bsr')) },
        });
      }
      if (work.entries.length) sheets.push(work);
    }
    if (!sources.length) fail('未找到有效竞品行。请确认工作表包含 ASIN 列及原始数据。');
    return { files, book, relationships, sheetList, sources, sheets };
  } catch (error) {
    if (error instanceof ListingContextError) throw error;
    fail('Excel 格式无法读取，请使用标准 .xlsx 工作簿。');
  }
}

function append(parent, name, ns = parent.namespaceURI) {
  const node = parent.ownerDocument.createElementNS(ns, name);
  parent.appendChild(node);
  return node;
}

function columnName(number) {
  let value = '';
  for (let n = number; n > 0; n = Math.floor((n - 1) / 26)) {
    value = String.fromCharCode(65 + (n - 1) % 26) + value;
  }
  return value;
}

function columnNumber(name) {
  return Array.from(name).reduce((value, char) => value * 26 + char.charCodeAt(0) - 64, 0);
}

function writeCell(row, column, index, value) {
  const cells = elements(row, 'c');
  const address = column + index;
  let cell = cells.find(item => item.getAttribute('r') === address);
  if (!cell) {
    cell = append(row, 'c');
    cell.setAttribute('r', address);
    const next = cells.find(item => columnNumber(item.getAttribute('r').replace(/\d+$/u, '')) > columnNumber(column));
    if (next) row.insertBefore(cell, next);
  }
  while (cell.firstChild) cell.removeChild(cell.firstChild);
  if (typeof value === 'number') {
    cell.setAttribute('t', 'n');
    append(cell, 'v').textContent = String(value);
    return;
  }
  cell.setAttribute('t', 'inlineStr');
  const t = append(append(cell, 'is'), 't');
  t.setAttributeNS(xmlSpace, 'xml:space', 'preserve');
  t.textContent = String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/gu, '');
}

export function exportCompetitorWorkbook(workbook, report) {
  const { files, book, relationships, sheetList, sheets } = workbook;
  const write = (path, doc) => { files[path] = strToU8(new XMLSerializer().serializeToString(doc)); };
  const results = new Map(report.competitors.map(row => [row.asin, row]));
  for (const { doc, path, header, columns, entries } of sheets) {
    let last = 0;
    for (const row of elements(first(doc.documentElement, 'sheetData'), 'row')) {
      for (const cell of elements(row, 'c')) {
        last = Math.max(last, columnNumber(cell.getAttribute('r').replace(/\d+$/u, '')));
      }
    }
    let next = last + 1;
    for (const label of ['备注', '结论']) {
      if (columns.has(label)) continue;
      const column = columnName(next++);
      columns.set(label, column);
      writeCell(header.row, column, header.index, label);
    }
    if (next > last + 1) {
      const dim = first(doc.documentElement, 'dimension');
      const bounds = dim?.getAttribute('ref').match(/^([A-Z]+\d+):?[A-Z]*(\d+)$/u);
      if (bounds) dim.setAttribute('ref', bounds[1] + ':' + columnName(next - 1) + bounds[2]);
    }
    for (const entry of entries) {
      const result = results.get(entry.asin);
      writeCell(entry.row, columns.get('备注'), entry.index, result.remark);
      writeCell(entry.row, columns.get('结论'), entry.index, result.conclusion);
    }
    write(path, doc);
  }

  const existing = elements(sheetList, 'sheet');
  const used = new Set(existing.map(sheet => sheet.getAttribute('name').toLowerCase()));
  let label = '分析汇总';
  for (let i = 2; used.has(label.toLowerCase()); i++) label = '分析汇总 ' + i;
  const rels = elements(relationships.documentElement, 'Relationship');
  let suffix = rels.length + 1;
  while (rels.some(rel => rel.getAttribute('Id') === 'rId' + suffix) ||
    files[`xl/worksheets/amazon-analysis-${suffix}.xml`]) suffix++;
  const id = 'rId' + suffix;
  const target = `worksheets/amazon-analysis-${suffix}.xml`;
  const info = append(sheetList, 'sheet');
  info.setAttribute('name', label);
  info.setAttribute('sheetId', String(1 + Math.max(0, ...existing.map(sheet => Number(sheet.getAttribute('sheetId'))))));
  info.setAttributeNS(officeRel, 'r:id', id);
  const rel = append(relationships.documentElement, 'Relationship');
  rel.setAttribute('Id', id);
  rel.setAttribute('Target', target);
  rel.setAttribute('Type', officeRel + '/worksheet');
  const types = xml(files['[Content_Types].xml']);
  const override = append(types.documentElement, 'Override');
  override.setAttribute('PartName', '/xl/' + target);
  override.setAttribute('ContentType', 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml');
  const summary = xml(strToU8(`<worksheet xmlns="${sheetNs}"><cols><col min="1" max="1" width="18" customWidth="1"/><col min="2" max="13" width="23" customWidth="1"/></cols><sheetData/></worksheet>`));
  const source = new Map(report.sources.map(row => [row.asin, row]));
  const rows = [
    ['商品', report.productName, '站点', report.scope.country, '规则版本', report.ruleSet?.release],
    [],
    ['竞品池'],
    ['ASIN', '层级', '来源表', '行号', '品牌', '价格', '评分', '评论数', '小类 BSR', '包装数', '单件价', '定位', '建议动作'],
    ...report.competitors.map(row => {
      const evidence = source.get(row.asin);
      return [row.asin, row.tier, evidence.locator.sheet, evidence.locator.row, evidence.metrics.brand, evidence.price,
        evidence.metrics.rating, evidence.metrics.reviews, evidence.metrics.bsr, evidence.quantity,
        evidence.unitPrice, row.positioning, row.action];
    }),
    [],
    ['产品对比与优势矩阵'],
    ['ASIN', '类型', '维度', '比较', '原文证据', '我方事实', '建议动作'],
    ...report.findings.map(item => [item.asin, { advantage: '优势', weakness: '弱势', opportunity: '机会' }[item.kind],
      item.dimension, item.comparison, item.quote,
      item.factIds.map(id => report.facts.find(fact => fact.id === id)?.label ?? id).join('、'), item.action]),
    [],
    ['待核实资料'],
    ...report.gaps.map(gap => [gap]),
  ];
  const body = first(summary.documentElement, 'sheetData');
  rows.forEach((values, index) => {
    const row = append(body, 'row');
    row.setAttribute('r', String(index + 1));
    values.forEach((value, column) => writeCell(row, columnName(column + 1), index + 1, value));
  });
  write('xl/' + target, summary);
  write('xl/workbook.xml', book);
  write('xl/_rels/workbook.xml.rels', relationships);
  write('[Content_Types].xml', types);
  return Buffer.from(zipSync(files));
}
