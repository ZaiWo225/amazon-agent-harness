import { zipSync, strToU8 } from 'fflate';

export function competitorWorkbook(asins = ['B0SYNTH001']) {
  const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const strings = ['ASIN', '售价(£)', '包装数量', '商品标题', '图片', '备注', '结论', 'Pot, box of four'];
  const cells = (row, values) => values.map((value, i) => typeof value === 'number'
    ? `<c r="${String.fromCharCode(65 + i)}${row}" t="s"><v>${value}</v></c>` : value).join('');
  const rows = asins.map((asin, index) => {
    const n = index + 2;
    const value = cells(n, [`<c r="A${n}" t="inlineStr"><is><t>${asin}</t></is></c>`,
      `<c r="B${n}"><v>12</v></c>`, `<c r="C${n}"><v>4</v></c>`, 7,
      `<c r="E${n}"><f>_xlfn.DISPIMG("fixture",1)</f></c>`]);
    return `<row r="${n}">${value}</row>`;
  }).join('');
  return Buffer.from(zipSync({
    '[Content_Types].xml': strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'),
    'xl/workbook.xml': strToU8(`<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets><sheet name="竞品" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml" Type="${rel}/worksheet"/></Relationships>`),
    'xl/sharedStrings.xml': strToU8(`<sst xmlns="${ns}">${strings.map(value => `<si><t>${value}</t></si>`).join('')}</sst>`),
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet xmlns="${ns}"><sheetData><row r="1">${cells(1, [0, 1, 2, 3, 4, 5, 6])}</row>${rows}</sheetData></worksheet>`),
    'xl/media/image1.png': Uint8Array.from([1, 2, 3]),
  }));
}
