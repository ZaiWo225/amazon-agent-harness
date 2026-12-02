import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const workflows = ['listing', 'competitors', 'keywords', 'advertising', 'images'];
const root = new URL('../rules/amazon/', import.meta.url);

export async function loadAmazonRules(directory = root) {
  const manifest = JSON.parse(await readFile(new URL('manifest.json', directory), 'utf8'));
  const release = manifest.release;
  if (typeof release !== 'string' || !/^\d{4}-\d\d-\d\d\.\d+$/u.test(release)) {
    throw new Error('Invalid Amazon operations rule release');
  }
  const documents = {};
  for (const [id, entry] of Object.entries(manifest.documents)) {
    if (!/^[a-zA-Z]+\.md$/u.test(entry.file) || !/^[a-f0-9]{64}$/u.test(entry.sha256)) {
      throw new Error(`Invalid Amazon rule document ${id}`);
    }
    const bytes = await readFile(new URL(entry.file, directory));
    if (bytes.length > 65_000 || createHash('sha256').update(bytes).digest('hex') !== entry.sha256) {
      throw new Error(`Amazon rule document ${id} failed its release integrity check`);
    }
    documents[id] = { id, source: entry.source, sha256: entry.sha256, text: bytes.toString('utf8') };
  }
  const byWorkflow = {};
  for (const id of workflows) {
    const rule = manifest.workflows[id];
    if (!rule || !Array.isArray(rule.documents) || !rule.documents.length ||
        rule.documents.some(name => !Object.hasOwn(documents, name))) {
      throw new Error(`Missing Amazon rule binding for ${id}`);
    }
    const sources = rule.documents.map(name => documents[name]);
    byWorkflow[id] = {
      title: rule.title,
      guide: rule.guide,
      text: sources.map(source => source.text).join('\n\n'),
      stamp: { workflow: id, release, documents: sources.map(({ id, source, sha256 }) => ({ id, source, sha256 })) },
    };
  }
  return { documents, byWorkflow };
}

export function rulePrompt(contract, rule) {
  if (!rule) return contract;
  return [
    contract,
    '以下是本操作已固定版本的业务 Skill。应用其判断规则；其中的表格、文件、工具和写作示例由工作台适配。输入证据不足的范围列为待核实。',
    rule.text,
    '仅按开头指定的 JSON 接口返回，保持已确认事实、标准分类和原始证据边界。',
  ].join('\n\n');
}
