// Preenche o formulário, clica em "Gerar PDF" e confere o PDF que sai.
// Uso: node tests/pdf.test.mjs [arquivo.html] [pasta para salvar os PDFs]
// Precisa de Node 22+, Microsoft Edge e internet (jsPDF vem do cdnjs).
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const html = resolve(process.argv[2] ?? 'index.html');
const outDir = process.argv[3];
const edge = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
const profile = mkdtempSync(join(tmpdir(), 'orc-'));
const port = 9400 + Math.floor(Math.random() * 500);
const browser = spawn(edge, ['--headless=new', `--remote-debugging-port=${port}`,
  `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const exited = new Promise(r => browser.on('exit', r));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const watchdog = setTimeout(() => { browser.kill(); console.error('tempo esgotado'); process.exit(2); }, 50000);

let target;
for (let i = 0; i < 60 && !target; i++) {
  await sleep(200);
  try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page'); } catch {}
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise(r => { ws.onopen = r; });
const waiting = new Map(); let seq = 0;
ws.onmessage = m => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d); };
const send = (method, params = {}) => new Promise(r => { waiting.set(++seq, r); ws.send(JSON.stringify({ id: seq, method, params })); });
const run = async expression => {
  const { result } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
  return result.result.value;
};

async function gerarPdf(nome, campos, itens) {
  await send('Page.navigate', { url: pathToFileURL(html).href });
  await sleep(300);
  for (let i = 0; i < 60; i++) {
    if (await run(`document.readyState === 'complete' && !!window.jspdf?.jsPDF.API.autoTable`)) break;
    await sleep(200);
  }
  const b64 = await run(`(async () => {
    const set = (el, v) => { if (el.type === 'checkbox') el.checked = v; else el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
    for (const [id, v] of Object.entries(${JSON.stringify(campos)})) set(document.getElementById(id), v);
    const itens = ${JSON.stringify(itens)};
    const linhas = () => [...document.querySelectorAll('#itemsBody tr')];
    while (linhas().length > itens.length) linhas()[0].querySelector('.f-rm').click();
    while (linhas().length < itens.length) document.getElementById('addRowBtn').click();
    linhas().forEach((tr, i) => ['f-qtd', 'f-un', 'f-desc', 'f-val'].forEach((c, j) => set(tr.querySelector('.' + c), itens[i][j])));
    let blob; const criar = URL.createObjectURL.bind(URL);
    URL.createObjectURL = b => { blob = b; return criar(b); };
    document.getElementById('pdfBtn').click();
    let s = ''; for (const x of new Uint8Array(await blob.arrayBuffer())) s += String.fromCharCode(x);
    return btoa(s);
  })()`);
  const pdf = Buffer.from(b64, 'base64');
  if (outDir) writeFileSync(join(outDir, nome + '.pdf'), pdf);
  // jsPDF grava o texto sem compressão: "x y Td" seguido de "(texto) Tj" (uma por linha de texto).
  const textos = []; let pagina = 0;
  for (const [, s] of pdf.toString('latin1').matchAll(/stream\r?\n([\s\S]*?)endstream/g)) {
    if (!s.includes(' Tj')) continue;
    pagina++;
    for (const [bloco] of s.matchAll(/\bBT\b[\s\S]*?\bET\b/g)) {
      let y = 0; const tl = parseFloat(bloco.match(/([\d.]+) TL/)?.[1] ?? 0);
      for (const m of bloco.matchAll(/(-?[\d.]+) (-?[\d.]+) Td|(T\*)|\(((?:\\.|[^\\)])*)\) Tj/g)) {
        if (m[2]) y += parseFloat(m[2]);
        else if (m[3]) y -= tl;
        else textos.push({ pagina, y, texto: m[4].replace(/\\(.)/g, '$1').replace(/\xa0/g, ' ') });
      }
    }
  }
  return textos;
}

const base = { orcNum: 'TESTE', emissao: '2026-12-29', cliente: 'Cliente Fictício LTDA', municipio: 'Campo Grande',
  htValor: 250, htQtd: 2.5, deslValor: 120, deslQtd: 1.5, kmValor: 2.35, kmQtd: 80 };
const achar = (t, s) => { const r = t.find(x => x.texto.includes(s)); assert.ok(r, `"${s}" não está no PDF`); return r; };

const testes = {
  async 'orçamento comum mantém os totais e ignora linha em branco'() {
    const t = await gerarPdf('comum', base, [[2, 'PC', 'Filtro de óleo', 89.9], [4, 'L', 'Óleo hidráulico', 35.5], [1, 'PC', '', 0]]);
    achar(t, 'Total de Peças: R$ 321,80'); achar(t, 'R$ 1.314,80');
    assert.ok(!t.some(x => x.texto.includes('Sem descrição')), 'linha em branco apareceu');
  },
  async 'item com valor e sem descrição aparece na lista'() {
    const t = await gerarPdf('sem-descricao', base, [[1, 'PC', 'Filtro', 400], [1, 'PC', '  ', 500]]);
    achar(t, 'Sem descrição'); achar(t, 'R$ 500,00'); achar(t, 'Total de Peças: R$ 900,00');
  },
  async 'quantidades usam vírgula decimal'() {
    const t = await gerarPdf('virgula', base, [[1.5, 'L', 'Óleo', 10]]);
    const n = s => t.filter(x => x.texto === s).length;
    assert.deepEqual([n('2,5'), n('1,5'), n('2.5'), n('1.5')], [1, 2, 0, 0]);
  },
  async 'cliente e endereço longos não sobrepõem o que vem abaixo'() {
    const t = await gerarPdf('longo', { ...base, cliente: 'Construtora e Incorporadora Fictícia de Exemplo do Centro Oeste LTDA',
      cep: '79000-000', endereco: 'Avenida Exemplo Muito Comprida do Distrito Industrial, 12345, Quadra 10, Lote 20, Galpão 3, Fundos' }, [[1, 'PC', 'Filtro', 10]]);
    // y do PDF cresce para cima; 8 pt é o espaço mínimo entre duas linhas de base
    assert.ok(achar(t, 'Oeste LTDA').y - achar(t, 'MUNICÍPIO').y >= 8, 'cliente sobrepõe município');
    assert.ok(achar(t, 'Fundos').y - achar(t, 'DADOS DO EQUIPAMENTO').y >= 8, 'endereço sobrepõe equipamento');
  },
  async 'texto digitado no item não vira HTML nem se perde ao adicionar linha'() {
    const texto = '1/2" <b>&quot;';
    await gerarPdf('html', base, [[1, texto, texto, 10]]);
    const r = await run(`(() => {
      document.getElementById('addRowBtn').click();
      const tr = document.querySelector('#itemsBody tr');
      return [tr.querySelector('.f-un').value, tr.querySelector('.f-desc').value, tr.querySelectorAll('b').length];
    })()`);
    assert.deepEqual(r, [texto, texto, 0]);
  },
  async 'assinatura fica na mesma página da observação'() {
    for (const n of [12, 14, 16, 17, 18, 19, 20, 40]) {
      const t = await gerarPdf('itens-' + n, base, Array.from({ length: n }, (_, i) => [1, 'PC', 'Item ' + (i + 1), 10]));
      const a = achar(t, 'Autorizo a Innomach');
      assert.equal(a.pagina, achar(t, 'OBSERVAÇÃO').pagina, `${n} itens: assinatura separada`);
      assert.ok(a.y > 30, `${n} itens: assinatura invade o rodapé`);
    }
  },
};

let falhas = 0;
for (const [nome, fn] of Object.entries(testes)) {
  try { await fn(); console.log('ok    ', nome); }
  catch (e) { falhas++; console.log('FALHOU', nome, '-', e.message.split('\n')[0]); }
}
clearTimeout(watchdog);
await send('Browser.close'); await exited;
try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
process.exit(falhas ? 1 : 0);
