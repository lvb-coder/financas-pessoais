import { useState, useEffect, useMemo, useRef, Component } from "react";
import { Plus, Settings, X, AlertTriangle, ChevronLeft, ChevronRight, ChevronDown, ChevronUp, Inbox, Check, LogOut, Landmark, RefreshCw, RotateCcw, Pencil, Lock, Eye, EyeOff, Shield, Undo2, Redo2, Moon, Sun, User, Menu } from "lucide-react";
import { PluggyConnect } from "pluggy-connect-sdk";
import { supabase } from "./supabaseClient";
import Auth from "./Auth";

const GROUPS = {
  essenciais: { label: "Essenciais", color: "#5FA377" },
  extras: { label: "Extras", color: "#C1613D" },
};

const DEFAULT_CATEGORIES = [
  { id: "condominio", name: "Condomínio", group: "essenciais", limit_value: 2000 },
  { id: "iptu", name: "IPTU", group: "essenciais", limit_value: 340 },
  { id: "gas", name: "Gás", group: "essenciais", limit_value: 75 },
  { id: "luz", name: "Luz", group: "essenciais", limit_value: 400 },
  { id: "internet", name: "Internet", group: "essenciais", limit_value: 360 },
  { id: "faculdade", name: "Faculdade", group: "essenciais", limit_value: 125 },
  { id: "erva", name: "Erva", group: "essenciais", limit_value: 0 },
  { id: "mercado", name: "Mercado/Farmácia", group: "essenciais", limit_value: 800 },
  { id: "kali", name: "Kali", group: "essenciais", limit_value: 0 },
  { id: "academia", name: "Academia", group: "essenciais", limit_value: 141 },
  { id: "manicure", name: "Manicure", group: "extras", limit_value: 250 },
  { id: "cabeleireira", name: "Cabeleireira", group: "extras", limit_value: 150 },
  { id: "personal", name: "Personal", group: "extras", limit_value: 0 },
  { id: "poledance", name: "Pole Dance", group: "extras", limit_value: 0 },
  { id: "espanhol", name: "Espanhol", group: "extras", limit_value: 0 },
  { id: "apps", name: "Apps", group: "extras", limit_value: 200 },
  { id: "roupascasa", name: "Roupas/Casa", group: "extras", limit_value: 250 },
  { id: "transporte", name: "Transporte", group: "extras", limit_value: 300 },
  { id: "lazer", name: "Lazer", group: "extras", limit_value: 300 },
  { id: "naoplanejado", name: "Não Planejado", group: "extras", limit_value: 0 },
  { id: "outros", name: "Outros", group: "extras", limit_value: 100 },
];

const TIPOS = ["Débito", "Crédito"];
const BANCOS = ["Nubank", "Bradesco", "Itaú"];

// Dicas de categoria pra estabelecimentos que a gente já sabe o que são,
// usadas só quando não existe estabelecimento/padrão cadastrado ainda.
const ESTABELECIMENTOS_CONHECIDOS = [
  { match: /nova primavera/i, categoryName: "Mercado/Farmácia" },
];

const currency = (v) =>
  (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const monthKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
const monthLabel = (d) =>
  d.toLocaleDateString("pt-BR", { month: "long", year: "numeric" }).replace(/^\w/, (c) => c.toUpperCase());

function competencia(tx, fechamentosFatura) {
  if (tx.competenciaOverride) return tx.competenciaOverride;
  if (tx.tipo === "Débito") return tx.data.slice(0, 7);
  const closings = fechamentosFatura
    .filter((f) => f.banco === tx.banco)
    .slice()
    .sort((a, b) => a.fechamento.localeCompare(b.fechamento));
  const txDate = new Date(tx.data + "T12:00:00");
  for (const c of closings) {
    if (txDate <= new Date(c.fechamento)) return c.competencia;
  }
  return tx.data.slice(0, 7); // nenhum fechamento futuro cadastrado ainda — usa o mês da própria compra
}

// Mostra a transação sempre na fatura calculada (fechamento do banco), pendente ou não —
// assim o mês em que ela aparece bate com o que o cartão de aprovação mostra.
function displayMonth(tx, fechamentosFatura) {
  return competencia(tx, fechamentosFatura);
}

function addFatura(competenciaStr, n) {
  const [y, m] = competenciaStr.split("-").map(Number);
  const dt = new Date(y, m - 1 + n, 1);
  return monthKey(dt);
}

function addMonths(dateStr, n) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, m - 1 + n, 1);
  const lastDay = new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate();
  dt.setDate(Math.min(d, lastDay));
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

function nearbyMonths() {
  const now = new Date();
  const list = [];
  for (let i = -1; i <= 3; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
    list.push(monthKey(d));
  }
  return list;
}

function matchPattern(patterns, estabelecimento) {
  const alvo = (estabelecimento || "").toLowerCase();
  return patterns.find((p) => alvo.includes(p.pattern));
}

function parseParcela(estabelecimento) {
  const m = (estabelecimento || "").trim().match(/(\d{1,2})\s*\/\s*(\d{1,2})\s*$/);
  if (m) return { atual: parseInt(m[1], 10), total: parseInt(m[2], 10) };
  return { atual: 1, total: 1 };
}

function stripParcela(estabelecimento) {
  return (estabelecimento || "").replace(/\s*\d{1,2}\s*\/\s*\d{1,2}\s*$/, "").trim();
}

function titleCase(str) {
  const conectores = new Set(["de", "da", "do", "das", "dos", "e", "no", "na", "nos", "nas"]);
  return (str || "")
    .toLowerCase()
    .split(" ")
    .filter(Boolean)
    .map((w, i) => (i > 0 && conectores.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

function stripPixPrefix(name) {
  return (name || "").replace(/^pix no cr[ée]dito\s*-\s*/i, "").trim();
}

// Pix pago no crédito costuma chegar como só o nome da pessoa, sem marcador nenhum de loja/processadora
function looksLikePersonName(text) {
  const t = stripParcela(text).trim();
  if (!t) return false;
  if (/\d/.test(t)) return false;
  if (/[*.]/.test(t)) return false;
  const words = t.split(/\s+/);
  if (words.length < 2) return false;
  const comercial = /\b(ltda|me|eireli|s\.?a\.?|com|pagamentos?|comercio|loja|shop|store|instituicao|iof|juros|multa|encargo|fatura|atrasad[ao]|tarifa|anuidade)\b/i;
  if (comercial.test(t)) return false;
  return true;
}

// Repete a mesma lógica de sugestão da tela de aprovação, só pra "adivinhar" o nome
// base (sem "Pix no Crédito -") de um pendente, sem de fato resolver/aprovar ele.
function guessBaseName(estabelecimento, merchants, patterns) {
  const patMatch = matchPattern(patterns, estabelecimento);
  if (patMatch) {
    const m = merchants.find((mm) => mm.id === patMatch.merchantId);
    if (m) return m.name.toLowerCase();
  }
  const alvo = estabelecimento.toLowerCase();
  const guess = merchants.find((m) => alvo.includes(m.name.toLowerCase()));
  if (guess) return guess.name.toLowerCase();
  const cleaned = stripParcela(estabelecimento).replace(/^pix no cr[éÃ]©?dito\s*-\s*/i, "").trim();
  return cleaned.toLowerCase();
}

function MaskText({ value, active, show, mono, dots = "••••" }) {
  if (!active) return <>{value}</>;
  return <span className={mono ? "mask-text mono" : "mask-text"}>{show ? value : dots}</span>;
}

function RevealButton({ onHoldChange, small }) {
  const onDown = (e) => {
    e.preventDefault();
    e.stopPropagation();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) {}
    onHoldChange(true);
  };
  const onUp = (e) => {
    e.preventDefault();
    e.stopPropagation();
    onHoldChange(false);
  };
  return (
    <button
      type="button"
      className="mask-peek"
      tabIndex={-1}
      aria-label="Manter pressionado para ver"
      onPointerDown={onDown}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onContextMenu={(e) => e.preventDefault()}
    >
      <Eye size={small ? 11 : 12} />
    </button>
  );
}

// Combina um rótulo fixo com um valor mascarável: no modo seguro, os dois
// escondem/aparecem juntos; fora dele, só o valor é mascarado (quando hidden).
function MaskLine({ label, value, hidden, seguro, mono }) {
  if (seguro) return <Mask value={`${label} ${value}`} active mono={mono} />;
  return <>{label} <Mask value={value} active={hidden} mono={mono} /></>;
}

function Mask({ value, active, mono, dots = "••••" }) {
  const [show, setShow] = useState(false);
  if (!active) return <>{value}</>;
  const onDown = (e) => {
    e.preventDefault();
    e.stopPropagation();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) {}
    setShow(true);
  };
  const onUp = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setShow(false);
  };
  return (
    <span
      className="mask-wrap"
      onPointerDown={onDown}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onContextMenu={(e) => e.preventDefault()}
    >
      <span className={mono ? "mask-text mono" : "mask-text"}>{show ? value : dots}</span>
      <button type="button" className="mask-peek" tabIndex={-1} aria-label="Manter pressionado para ver">
        <Eye size={10} />
      </button>
    </span>
  );
}

function displayBanco(b) {
  return b === "Nubank" ? "NuBank" : b;
}

// Mostra só a pendente mais antiga de cada grupo (mesmo banco/tipo/valor/nome-adivinhado) —
// evita um card por mês pra compra parcelada que o banco manda solta. Aprovar a que aparece
// já limpa as escondidas (mesma lógica usada na aprovação).
function dedupPendentes(list, merchants, patterns) {
  const ordenada = [...list].sort((a, b) => a.data.localeCompare(b.data));
  const vistos = new Set();
  const resultado = [];
  for (const t of ordenada) {
    if (t.parcelaTotal > 1) { resultado.push(t); continue; }
    const chave = `${t.banco}|${t.tipo}|${t.valor.toFixed(2)}|${guessBaseName(t.estabelecimento, merchants, patterns)}`;
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    resultado.push(t);
  }
  return resultado;
}

// Resumo (totais) de um conjunto de transações — usado tanto pelo card por banco quanto
// pelo card "Total" consolidado. Sempre fixo (não muda com a busca) — o resultado da busca
// aparece num resumo separado, embaixo da seleção mês/todos.
function calcularResumoFatura(txs) {
  const approved = txs.filter((t) => t.status === "categorizado");
  const isProgramada = (t) => t.parcelaAtual > 1;
  const programadas = approved.filter(isProgramada);
  const novas = approved.filter((t) => !isProgramada(t));
  const totalNovas = novas.reduce((s, t) => s + Number(t.valor), 0);
  const totalProgramadas = programadas.reduce((s, t) => s + Number(t.valor), 0);
  const pending = txs.filter((t) => t.status !== "categorizado");
  const pix = approved.filter((t) => t.pixCredito);
  const totalPix = pix.reduce((s, t) => s + Number(t.valor), 0);
  return { novas, programadas, pix, totalNovas, totalProgramadas, totalPix, totalFatura: totalNovas + totalProgramadas, pendingCount: pending.length };
}

function FaturaTotalCard({ transactions, hidden, seguro }) {
  const r = calcularResumoFatura(transactions);
  if (transactions.length === 0) return null;
  return (
    <section className="bank-group bank-group-total">
      <div className="group-head">
        <h2><Mask value="Total" active={seguro} /></h2>
        {r.pendingCount > 0 && <span className="group-total of">{r.pendingCount} pendente(s)</span>}
      </div>
      <div className="fatura-summary">
        <span>{seguro ? <Mask value={`Total da fatura ${currency(r.totalFatura)} (${r.novas.length + r.programadas.length})`} active mono /> : <>Total da fatura <strong><Mask value={currency(r.totalFatura)} active={hidden} mono /></strong> ({r.novas.length + r.programadas.length})</>}</span>
        <span>{seguro ? <Mask value={`Novas transações ${currency(r.totalNovas)} (${r.novas.length})`} active mono /> : <>Novas transações <strong><Mask value={currency(r.totalNovas)} active={hidden} mono /></strong> ({r.novas.length})</>}</span>
        <span>{seguro ? <Mask value={`Parcelas programadas ${currency(r.totalProgramadas)} (${r.programadas.length})`} active mono /> : <>Parcelas programadas <strong><Mask value={currency(r.totalProgramadas)} active={hidden} mono /></strong> ({r.programadas.length})</>}</span>
        {r.pix.length > 0 && (
          <span>{seguro ? <Mask value={`Pix no Crédito ${currency(r.totalPix)} (${r.pix.length})`} active mono /> : <>Pix no Crédito <strong><Mask value={currency(r.totalPix)} active={hidden} mono /></strong> ({r.pix.length})</>}</span>
        )}
      </div>
    </section>
  );
}


function CartaoResumoLinha({ banco, txs, hidden, seguro }) {
  const [aberto, setAberto] = useState(false);
  const r = calcularResumoFatura(txs);
  if (txs.length === 0) return null;
  const pct = (v) => (r.totalFatura > 0 ? (v / r.totalFatura) * 100 : 0);
  return (
    <div className="cartao-resumo-linha">
      <button className="cartao-resumo-head" onClick={() => setAberto((v) => !v)}>
        {aberto ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        <span className="cartao-resumo-nome"><Mask value={displayBanco(banco)} active={seguro} /></span>
        <span className="cartao-resumo-valor"><Mask value={currency(r.totalFatura)} active={hidden} mono /></span>
      </button>
      {aberto && (
        <div className="cartao-resumo-detalhe">
          <div><span>Novas transações</span><span><Mask value={currency(r.totalNovas)} active={hidden} mono /> <span className="cat-pct">({pct(r.totalNovas).toFixed(0)}%)</span></span></div>
          <div><span>Parcelas programadas</span><span><Mask value={currency(r.totalProgramadas)} active={hidden} mono /> <span className="cat-pct">({pct(r.totalProgramadas).toFixed(0)}%)</span></span></div>
          {r.pix.length > 0 && <div><span>Pix no Crédito</span><span><Mask value={currency(r.totalPix)} active={hidden} mono /> <span className="cat-pct">({pct(r.totalPix).toFixed(0)}%)</span></span></div>}
        </div>
      )}
    </div>
  );
}

function GrupoLinha({ meta, spent, planned, categoriasDoGrupo, spentByCategory, categorizadas, merchants, hidden, seguro }) {
  const [aberto, setAberto] = useState(false);
  const pctReal = planned > 0 ? (spent / planned) * 100 : 0;
  const pct = Math.min(100, pctReal);
  const over = planned > 0 && spent > planned;
  return (
    <div className="grupo-linha">
      <button className="grupo-linha-head" onClick={() => setAberto((v) => !v)}>
        {aberto ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        <span className="dot" style={{ background: meta.color }} />
        <span className="grupo-linha-nome">{meta.label}</span>
        <span className={"cat-values" + (over ? " over" : "")}><Mask value={currency(spent)} active={hidden} mono /> <span className="of">/ <Mask value={currency(planned)} active={hidden} mono /></span> <span className="cat-pct">({pctReal.toFixed(0)}%)</span></span>
      </button>
      <div className="cat-bar"><div className="cat-bar-fill" style={{ width: `${pct}%`, background: over ? "var(--danger)" : meta.color }} /></div>
      {aberto && (
        <div className="grupo-categorias">
          {categoriasDoGrupo.map((c) => {
            const spentCat = spentByCategory[c.id] || 0;
            const txsCategoria = categorizadas.filter((t) => t.categoryId === c.id);
            return (
              <CategoriaLinha key={c.id} categoria={c} spent={spentCat} planned={Number(c.limit)} txs={txsCategoria} merchants={merchants} hidden={hidden} seguro={seguro} />
            );
          })}
        </div>
      )}
    </div>
  );
}

function GraficoLinha({ dados, maxValor }) {
  const [hoverIdx, setHoverIdx] = useState(null);
  const svgRef = useRef(null);
  if (dados.length === 0) return null;
  const W = 100, H = 100, PAD = 4;
  const pontos = dados.map((d, i) => {
    const x = dados.length > 1 ? (i / (dados.length - 1)) * W : W / 2;
    const y = H - PAD - ((d.valor / maxValor) * (H - PAD * 2));
    return { x, y, ...d };
  });
  const linha = pontos.map((p) => `${p.x},${p.y}`).join(" ");
  const area = `0,${H} ${linha} ${W},${H}`;

  const moverMouse = (e) => {
    if (!svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const xPct = ((e.clientX - rect.left) / rect.width) * W;
    let melhorIdx = 0, menorDist = Infinity;
    pontos.forEach((p, i) => {
      const dist = Math.abs(p.x - xPct);
      if (dist < menorDist) { menorDist = dist; melhorIdx = i; }
    });
    setHoverIdx(melhorIdx);
  };

  const pHover = hoverIdx !== null ? pontos[hoverIdx] : null;

  return (
    <div className="grafico-linha-wrap">
      <div className="grafico-linha-svg-area">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          className="grafico-linha-svg"
          onMouseMove={moverMouse}
          onMouseLeave={() => setHoverIdx(null)}
        >
          <polygon points={area} fill="var(--gold)" opacity="0.12" />
          <polyline points={linha} fill="none" stroke="var(--gold)" strokeWidth="1.2" vectorEffect="non-scaling-stroke" />
          {pHover && (
            <line x1={pHover.x} y1="0" x2={pHover.x} y2={H} stroke="var(--muted)" strokeWidth="0.4" strokeDasharray="2,2" vectorEffect="non-scaling-stroke" />
          )}
        </svg>
        {pHover && (
          <div className="grafico-linha-ponto" style={{ left: `${pHover.x}%`, top: `${pHover.y}%` }} />
        )}
        {pHover && (
          <div className="grafico-linha-tooltip" style={{ left: `${pHover.x}%` }}>
            <strong>{pHover.dia}</strong><br />{currency(pHover.valor)}</div>
        )}
      </div>
      <div className="grafico-linha-labels">
        {dados.map((d, i) => (
          (d.diaNum % 5 === 0 || d.diaNum === 1) && <span key={i} className="evolucao-label">{d.dia}</span>
        ))}
      </div>
    </div>
  );
}

function CategoriaLinha({ categoria, spent, planned, txs, merchants, hidden, seguro }) {
  const [aberto, setAberto] = useState(false);
  const pctReal = planned > 0 ? (spent / planned) * 100 : 0;
  const pct = Math.min(100, pctReal);
  const over = planned > 0 && spent > planned;
  return (
    <div className="categoria-linha">
      <button className="categoria-linha-head" onClick={() => setAberto((v) => !v)}>
        {aberto ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        <span className="cat-name"><Mask value={categoria.name} active={seguro} /></span>
        <span className={"cat-values" + (over ? " over" : "")}><Mask value={currency(spent)} active={hidden} mono /> <span className="of">/ <Mask value={currency(planned)} active={hidden} mono /></span> <span className="cat-pct">({pctReal.toFixed(0)}%)</span></span>
      </button>
      <div className="cat-bar"><div className="cat-bar-fill" style={{ width: `${pct}%`, background: over ? "var(--danger)" : "var(--gold)" }} /></div>
      {aberto && (
        <div className="categoria-transacoes">
          {txs.length === 0 ? (
            <p className="empty" style={{ margin: "6px 0" }}>Nenhuma transação nessa categoria ainda.</p>
          ) : (
            txs.map((t) => {
              const merch = merchants.find((m) => m.id === t.merchantId);
              return (
                <div key={t.id} className="categoria-transacao-item">
                  <span>{t.data.slice(8, 10)}/{t.data.slice(5, 7)}</span>
                  <span className="categoria-transacao-nome"><Mask value={merch?.name || t.estabelecimento} active={seguro} /></span>
                  <span><Mask value={currency(t.valor)} active={hidden} mono /></span>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

function matchesSearch(tx, categories, merchants, query, fechamentosFatura) {
  const q = query.trim().toLowerCase();
  if (!q) return true;

  const merch = merchants.find((m) => m.id === tx.merchantId);
  const nome = (merch?.name || tx.estabelecimento).toLowerCase();
  if (nome.includes(q)) return true;

  // busca também pelo texto original que veio na fatura, mesmo já tendo um estabelecimento
  // normalizado vinculado — útil pra achar pelo nome cru do banco
  if (tx.estabelecimento && tx.estabelecimento.toLowerCase().includes(q)) return true;

  const cat = categories.find((c) => c.id === tx.categoryId);
  if (cat && cat.name.toLowerCase().includes(q)) return true;

  const dataFmt = `${tx.data.slice(8, 10)}/${tx.data.slice(5, 7)}`;
  if (dataFmt.includes(q) || tx.data.includes(q)) return true;

  if (fechamentosFatura) {
    const fatura = competencia(tx, fechamentosFatura);
    if (fatura.toLowerCase().includes(q)) return true;
  }

  const parcelaStr = `${tx.parcelaAtual}/${tx.parcelaTotal}`;
  if (parcelaStr.includes(q)) return true;

  const qNum = q.replace(",", ".").replace(/[^\d.]/g, "");
  if (qNum) {
    const total = (tx.valor * tx.parcelaTotal).toFixed(2);
    const mensal = tx.valor.toFixed(2);
    if (total.includes(qNum) || mensal.includes(qNum)) return true;
  }
  return false;
}

// Duas transações "parecidas": mesmo estabelecimento + categoria, valor a até R$5 de diferença
function isSimilar(a, b) {
  return a.merchantId && a.merchantId === b.merchantId && a.categoryId === b.categoryId && a.banco === b.banco && Math.abs(a.valor - b.valor) <= 0.5;
}

// Agrupa transações aprovadas (e ainda não revisadas) que parecem duplicadas,
// só entre transações da MESMA fatura (mês).
function findDuplicateGroups(transactions, fechamentosFatura) {
  const candidates = transactions
    .filter((t) => t.status === "categorizado" && !t.duplicateReviewed && t.merchantId)
    .map((t) => ({ ...t, _fatura: competencia(t, fechamentosFatura) }));
  const used = new Set();
  const groups = [];
  for (const t of candidates) {
    if (used.has(t.id)) continue;
    const group = candidates.filter((o) => o._fatura === t._fatura && isSimilar(o, t));
    if (group.length > 1) {
      group.forEach((g) => used.add(g.id));
      groups.push(group.sort((a, b) => b.data.localeCompare(a.data)));
    }
  }
  return groups;
}

// -- Mapeadores entre linhas do Supabase (snake_case) e o formato usado na UI --
const mapCategory = (row) => ({ id: row.id, name: row.name, group: row.group, limit: row.limit_value });
const mapTransaction = (row) => ({
  id: row.id, data: row.data, estabelecimento: row.estabelecimento, valor: Number(row.valor),
  tipo: row.tipo, banco: row.banco, status: row.status, categoryId: row.category_id, merchantId: row.merchant_id,
  competenciaOverride: row.competencia_override, projetada: row.projetada,
  parcelaAtual: row.parcela_atual, parcelaTotal: row.parcela_total, paymentData: row.payment_data,
  duplicateReviewed: row.duplicate_reviewed, origemId: row.origem_id, conferido: row.conferido,
  excluidaEm: row.excluida_em, pixCredito: row.pix_credito,
});
// inverso de mapTransaction — usado só pra restaurar uma linha inteira no desfazer/refazer
const toDbRow = (t, userId) => ({
  id: t.id, data: t.data, estabelecimento: t.estabelecimento, valor: t.valor,
  tipo: t.tipo, banco: t.banco, status: t.status, category_id: t.categoryId ?? null, merchant_id: t.merchantId ?? null,
  competencia_override: t.competenciaOverride ?? null, projetada: !!t.projetada,
  parcela_atual: t.parcelaAtual, parcela_total: t.parcelaTotal, payment_data: t.paymentData ?? null,
  duplicate_reviewed: !!t.duplicateReviewed, origem_id: t.origemId ?? null, conferido: !!t.conferido,
  excluida_em: t.excluidaEm ?? null, pix_credito: !!t.pixCredito, user_id: userId,
});
const mapMerchant = (row) => ({ id: row.id, name: row.name, categoryId: row.category_id });
const mapPattern = (row) => ({ id: row.id, pattern: row.pattern, merchantId: row.merchant_id });
const mapFechamento = (row) => ({ id: row.id, banco: row.banco, competencia: row.competencia, fechamento: row.fechamento });

function loadLS(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v ? JSON.parse(v) : fallback;
  } catch {
    return fallback;
  }
}
function saveLS(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
}

class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div style={{ minHeight: "100vh", background: "#FFF7F8", color: "#1F2937", padding: 24, fontFamily: "sans-serif" }}>
          <h2 style={{ color: "#E5484D" }}>Deu um erro na tela</h2>
          <p>Isso costuma acontecer depois de uma atualização, quando dados salvos no navegador ficam num formato antigo.</p>
          <p style={{ fontSize: 12, opacity: 0.7, marginTop: 16 }}>{String(this.state.error?.message || this.state.error)}</p>
          <button
            onClick={() => { localStorage.clear(); window.location.reload(); }}
            style={{ marginTop: 16, background: "#C23B6B", color: "#FFFFFF", border: "none", borderRadius: 999, padding: "10px 18px", fontWeight: 600, cursor: "pointer" }}
          >
            Limpar preferências salvas e recarregar
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [session, setSession] = useState(undefined); // undefined = carregando, null = deslogado

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  return (
    <ErrorBoundary>
      {session === undefined ? (
        <div style={{ minHeight: "100vh", background: "#FFF7F8" }} />
      ) : !session ? (
        <Auth />
      ) : (
        <Dashboard userId={session.user.id} />
      )}
    </ErrorBoundary>
  );
}

function Dashboard({ userId }) {
  const [loaded, setLoaded] = useState(false);
  const [categories, setCategories] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [merchants, setMerchants] = useState([]);
  const [patterns, setPatterns] = useState([]);
  const [fechamentosFatura, setFechamentosFatura] = useState([]);
  const [cursor, setCursor] = useState(new Date());
  const [showAdd, setShowAdd] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showSyncOpcoes, setShowSyncOpcoes] = useState(false);
  const [showConta, setShowConta] = useState(false);
  const [secao, setSecao] = useState(() => loadLS("secao", "inicio"));
  const [menuAberto, setMenuAberto] = useState(false);
  const [tema, setTema] = useState(() => loadLS("tema", "light"));
  const [bankItems, setBankItems] = useState([]);
  useEffect(() => { saveLS("secao", secao); }, [secao]);
  useEffect(() => { saveLS("tema", tema); }, [tema]);
  const [error, setError] = useState("");
  const [undoStack, setUndoStack] = useState(() => loadLS(`undoStack_${userId}`, []));
  const formatarTx = (tx) => {
    const merch = merchants.find((m) => m.id === tx.merchantId);
    const cat = categories.find((c) => c.id === tx.categoryId);
    const nome = merch?.name || tx.estabelecimento;
    const nomeComPix = tx.pixCredito ? `${nome} - Pix no Crédito` : nome;
    return [
      `Data: ${tx.data.slice(8, 10)}/${tx.data.slice(5, 7)}/${tx.data.slice(2, 4)}`,
      `Cartão: ${displayBanco(tx.banco)}`,
      `Estabelecimento: ${nomeComPix}`,
      `Categoria: ${cat?.name || "—"}`,
      `Fatura: ${competencia(tx, fechamentosFatura)}`,
      `Parcela: ${tx.parcelaAtual}/${tx.parcelaTotal}`,
      `Valor total: ${currency(tx.valor * tx.parcelaTotal)}`,
      `Valor/mês: ${currency(tx.valor)}`,
    ].join("\n");
  };

  // Copiar sem checkbox nenhuma: detecta sozinho quais linhas de transação (.tx-row com
  // data-tx-id) fazem parte do texto selecionado — seja uma só ou várias arrastando/selecionando
  // por cima de várias — e formata cada uma, separadas por linha em branco.
  useEffect(() => {
    const handler = (e) => {
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return;
      const range = selection.getRangeAt(0);
      const linhas = document.querySelectorAll(".tx-row[data-tx-id]");
      const idsNaSelecao = [];
      linhas.forEach((el) => {
        if (range.intersectsNode(el)) idsNaSelecao.push(el.getAttribute("data-tx-id"));
      });
      if (idsNaSelecao.length === 0) return; // nada de transação selecionado, deixa o padrão do navegador
      const txsSelecionadas = idsNaSelecao.map((id) => transactions.find((t) => t.id === id)).filter(Boolean);
      if (txsSelecionadas.length === 0) return;
      e.preventDefault();
      const texto = txsSelecionadas.map(formatarTx).join("\n\n");
      e.clipboardData.setData("text/plain", texto);
    };
    document.addEventListener("copy", handler);
    return () => document.removeEventListener("copy", handler);
  }, [transactions, merchants, categories, fechamentosFatura]);

  const [redoStack, setRedoStack] = useState(() => loadLS(`redoStack_${userId}`, []));
  const [desfazendo, setDesfazendo] = useState(false);
  const MAX_HISTORICO = 20;

  useEffect(() => { saveLS(`undoStack_${userId}`, undoStack); }, [undoStack, userId]);
  useEffect(() => { saveLS(`redoStack_${userId}`, redoStack); }, [redoStack, userId]);

  // Chame no INÍCIO de qualquer ação que grava no banco, antes de mexer em transactions —
  // guarda uma foto de como as transações estavam, pra dar pra desfazer depois.
  const registrarAntesDe = (label) => {
    if (desfazendo) return; // desfazer/refazer não deve virar uma nova entrada no histórico
    setUndoStack((prev) => [...prev.slice(-(MAX_HISTORICO - 1)), { label, snapshot: transactions.map((t) => ({ ...t })) }]);
    setRedoStack([]);
  };

  // Restaura uma foto do histórico: um upsert por linha (em paralelo, pra não perder muita
  // velocidade) — em lote só dava esse erro do Postgres quando duas linhas do snapshot
  // acabavam batendo no mesmo conflito dentro do mesmo comando.
  const restaurarSnapshot = async (snapshot) => {
    const idsAntes = new Set(snapshot.map((t) => t.id));
    const idsParaApagar = transactions.filter((t) => !idsAntes.has(t.id)).map((t) => t.id);
    if (snapshot.length > 0) {
      const resultados = await Promise.all(
        snapshot.map((t) => supabase.from("transactions").upsert(toDbRow(t, userId)))
      );
      const comErro = resultados.find((r) => r.error);
      if (comErro) { setError(comErro.error.message); return false; }
    }
    if (idsParaApagar.length > 0) {
      const { error: delErr } = await supabase.from("transactions").delete().in("id", idsParaApagar);
      if (delErr) { setError(delErr.message); return false; }
    }
    setTransactions(snapshot);
    return true;
  };

  const desfazer = async () => {
    if (undoStack.length === 0) return;
    setDesfazendo(true);
    try {
      const ultimo = undoStack[undoStack.length - 1];
      setUndoStack((prev) => prev.slice(0, -1));
      setRedoStack((prev) => [...prev.slice(-(MAX_HISTORICO - 1)), { label: ultimo.label, snapshot: transactions.map((t) => ({ ...t })) }]);
      await restaurarSnapshot(ultimo.snapshot);
    } finally {
      setDesfazendo(false);
    }
  };

  const refazer = async () => {
    if (redoStack.length === 0) return;
    setDesfazendo(true);
    try {
      const ultimo = redoStack[redoStack.length - 1];
      setRedoStack((prev) => prev.slice(0, -1));
      setUndoStack((prev) => [...prev.slice(-(MAX_HISTORICO - 1)), { label: ultimo.label, snapshot: transactions.map((t) => ({ ...t })) }]);
      await restaurarSnapshot(ultimo.snapshot);
    } finally {
      setDesfazendo(false);
    }
  };

  // Ctrl+Z desfaz, Ctrl+Y refaz — não interfere se você estiver digitando em algum campo
  // (input, textarea), pra não atrapalhar o "desfazer digitação" normal do navegador.
  useEffect(() => {
    const handler = (e) => {
      const tag = document.activeElement?.tagName;
      const editando = tag === "INPUT" || tag === "TEXTAREA" || document.activeElement?.isContentEditable;
      if (editando) return;
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        desfazer();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        refazer();
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [desfazer, refazer]);

  const [connecting, setConnecting] = useState(false);
  const [incomes, setIncomes] = useState([]);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState("");
  const [view, setView] = useState(() => loadLS("view", "transacoes"));
  const [search, setSearch] = useState("");
  const [subView, setSubView] = useState(() => loadLS("subView", "mensal")); // mensal | geral
  const [privacyMode, setPrivacyMode] = useState(() => loadLS("privacyMode", "normal")); // normal | privado | seguro
  const [geralFiltros, setGeralFiltros] = useState(() => ({
    estabs: [], categorias: [], bancos: [], datas: [], faturas: [],
    ...loadLS("geralFiltros", {}),
  }));
  const [geralSort, setGeralSort] = useState(() => loadLS("geralSort", { key: "data", dir: -1 }));
  const [lixeiraFiltros, setLixeiraFiltros] = useState(() => ({
    estabs: [], categorias: [], bancos: [], datas: [], faturas: [],
    ...loadLS("lixeiraFiltros", {}),
  }));
  const hidden = privacyMode !== "normal";
  const seguro = privacyMode === "seguro";

  useEffect(() => { saveLS("view", view); }, [view]);
  useEffect(() => { saveLS("subView", subView); }, [subView]);
  useEffect(() => { saveLS("privacyMode", privacyMode); }, [privacyMode]);
  useEffect(() => { saveLS("geralFiltros", geralFiltros); }, [geralFiltros]);
  useEffect(() => { saveLS("geralSort", geralSort); }, [geralSort]);
  useEffect(() => { saveLS("lixeiraFiltros", lixeiraFiltros); }, [lixeiraFiltros]);

  const resetFiltros = () => {
    setGeralFiltros({ estabs: [], categorias: [], bancos: [], datas: [], faturas: [] });
    setGeralSort({ key: "data", dir: -1 });
    setCursor(new Date());
  };

  useEffect(() => {
    document.title = seguro ? "•••" : "XCore";
  }, [seguro]);

  const [syncController, setSyncController] = useState(null);

  const syncBank = async (opcoes) => {
    setSyncing(true);
    setSyncMsg("");
    setError("");
    const controller = new AbortController();
    setSyncController(controller);
    try {
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
      if (!supabaseUrl) throw new Error("VITE_SUPABASE_URL não está configurada nesse ambiente.");
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) throw new Error("Sessão expirada — sai e entra de novo.");
      const res = await fetch(`${supabaseUrl}/functions/v1/pluggy-sync`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(opcoes || {}),
        signal: controller.signal,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erro ao sincronizar.");
      setSyncMsg(`${data.novasDespesas} gasto(s) novo(s) esperando aprovação, ${data.novasRendas} recebimento(s) novo(s).`);
      const { data: inc } = await supabase.from("incomes").select("*").order("data", { ascending: false });
      setIncomes(inc || []);
    } catch (e) {
      if (e.name === "AbortError") {
        setSyncMsg("Sincronização cancelada. O que já tinha sido trazido até agora continua salvo — nada foi perdido.");
      } else {
        setError(e.message || "Não consegui sincronizar agora.");
      }
    } finally {
      setSyncing(false);
      setSyncController(null);
    }
  };

  const cancelSync = () => {
    syncController?.abort();
  };

  const connectBank = async () => {
    setConnecting(true);
    setError("");
    try {
      const { data, error: fnError } = await supabase.functions.invoke("pluggy-connect-token");
      if (fnError) throw fnError;
      const pluggyConnect = new PluggyConnect({
        connectToken: data.connectToken,
        includeSandbox: false,
        onSuccess: async (itemData) => {
          const novoItem = { id: itemData.item.id, institution: itemData.item.connector?.name || "Banco", user_id: userId };
          const { error: insErr } = await supabase
            .from("bank_items")
            .insert(novoItem);
          if (insErr) setError(insErr.message);
          else setBankItems((prev) => [...prev, novoItem]);
          setConnecting(false);
        },
        onError: (err) => {
          setError(err.message || "Erro ao conectar o banco.");
          setConnecting(false);
        },
        onClose: () => setConnecting(false),
      });
      pluggyConnect.init();
    } catch (e) {
      setError(e.message || "Não consegui iniciar a conexão com o banco.");
      setConnecting(false);
    }
  };

  // Carga inicial + garante categorias padrão na primeira vez
  useEffect(() => {
    (async () => {
      try {
        let { data: cats, error: catErr } = await supabase.from("categories").select("*").order("name");
        if (catErr) throw catErr;
        if (!cats || cats.length === 0) {
          const seed = DEFAULT_CATEGORIES.map((c) => ({ ...c, user_id: userId }));
          const { data: inserted, error: insErr } = await supabase.from("categories").insert(seed).select();
          if (insErr) throw insErr;
          cats = inserted;
        }
        setCategories(cats.map(mapCategory));

        const { data: items } = await supabase.from("bank_items").select("*");
        setBankItems(items || []);

        // busca em páginas — o Supabase limita a 1000 linhas por consulta por padrão
        let txs = [];
        let pagina = 0;
        const TAMANHO_PAGINA = 1000;
        while (true) {
          const { data: lote, error: txErr } = await supabase
            .from("transactions")
            .select("*")
            .order("data", { ascending: false })
            .range(pagina * TAMANHO_PAGINA, pagina * TAMANHO_PAGINA + TAMANHO_PAGINA - 1);
          if (txErr) throw txErr;
          txs = txs.concat(lote || []);
          if (!lote || lote.length < TAMANHO_PAGINA) break;
          pagina++;
        }
        setTransactions(txs.map(mapTransaction));

        const { data: merch, error: merchErr } = await supabase.from("merchants").select("*").order("name");
        if (merchErr) throw merchErr;
        setMerchants((merch || []).map(mapMerchant));

        const { data: pats, error: patsErr } = await supabase.from("merchant_patterns").select("*");
        if (patsErr) throw patsErr;
        setPatterns((pats || []).map(mapPattern));

        const { data: fech, error: fechErr } = await supabase.from("fechamentos_fatura").select("*");
        if (fechErr) throw fechErr;
        setFechamentosFatura((fech || []).map(mapFechamento));

        const { data: inc } = await supabase.from("incomes").select("*").order("data", { ascending: false });
        setIncomes(inc || []);
      } catch (e) {
        setError(e.message || "Erro ao carregar seus dados.");
      } finally {
        setLoaded(true);
      }
    })();
  }, [userId]);

  // Tempo real: qualquer mudança nas transações (inclusive de outro dispositivo) atualiza a tela na hora
  useEffect(() => {
    const channel = supabase
      .channel("transactions-realtime")
      .on("postgres_changes", { event: "*", schema: "public", table: "transactions" }, (payload) => {
        setTransactions((prev) => {
          if (payload.eventType === "DELETE") return prev.filter((t) => t.id !== payload.old.id);
          const row = mapTransaction(payload.new);
          const exists = prev.some((t) => t.id === row.id);
          return exists ? prev.map((t) => (t.id === row.id ? row : t)) : [row, ...prev];
        });
      })
      .subscribe();
    return () => supabase.removeChannel(channel);
  }, []);

  const currentMonth = monthKey(cursor);
  const monthTx = useMemo(
    () => transactions.filter((t) => t.status !== "excluida" && displayMonth(t, fechamentosFatura) === currentMonth),
    [transactions, currentMonth, fechamentosFatura]
  );
  const categorizadas = monthTx.filter((t) => t.status === "categorizado");
  const pendingCount = monthTx.filter((t) => t.status !== "categorizado").length;
  const pendingTotalCount = useMemo(() => transactions.filter((t) => t.status !== "categorizado" && t.status !== "excluida").length, [transactions]);
  const excluidas = useMemo(() => transactions.filter((t) => t.status === "excluida"), [transactions]);
  const duplicateGroups = useMemo(() => findDuplicateGroups(transactions, fechamentosFatura), [transactions, fechamentosFatura]);

  const spentByCategory = useMemo(() => {
    const map = {};
    categorizadas.forEach((t) => { map[t.categoryId] = (map[t.categoryId] || 0) + Number(t.valor); });
    return map;
  }, [categorizadas]);

  const totals = useMemo(() => {
    const out = { essenciais: { planned: 0, spent: 0 }, extras: { planned: 0, spent: 0 } };
    categories.forEach((c) => {
      out[c.group].planned += Number(c.limit);
      out[c.group].spent += spentByCategory[c.id] || 0;
    });
    return out;
  }, [categories, spentByCategory]);

  const monthIncomes = useMemo(
    () => incomes.filter((i) => i.data.slice(0, 7) === currentMonth),
    [incomes, currentMonth]
  );
  const totalIncome = monthIncomes.reduce((s, i) => s + Number(i.valor), 0);

  const addRawTransaction = async ({ data, estabelecimento, valor, tipo, banco, categoryId, competenciaOverride, parcelaAtual, parcelaTotal }) => {
    registrarAntesDe(`Adicionar "${estabelecimento}"`);
    const name = titleCase(estabelecimento.trim());
    const { data: merchant, error: merchErr } = await supabase
      .from("merchants")
      .upsert({ name, category_id: categoryId, user_id: userId }, { onConflict: "name,user_id" })
      .select()
      .single();
    if (merchErr) { setError(merchErr.message); return; }
    setMerchants((prev) => [...prev.filter((m) => m.id !== merchant.id), mapMerchant(merchant)]);

    const row = {
      data, estabelecimento: name, valor: parseFloat(valor), tipo, banco, user_id: userId,
      status: "categorizado", category_id: categoryId, merchant_id: merchant.id,
      parcela_atual: parcelaAtual, parcela_total: parcelaTotal,
      competencia_override: competenciaOverride || null,
    };
    const { data: inserted, error } = await supabase.from("transactions").insert(row).select().single();
    if (error) { setError(error.message); return; }
    setTransactions((prev) => [mapTransaction(inserted), ...prev]);
    setShowAdd(false);
  };

  // Aprova (ou edita) uma transação: identifica o estabelecimento e já define a categoria, tudo de uma vez.
  // Funciona tanto pra aprovar uma pendente quanto pra editar uma já aprovada — sem mudar o status nesse segundo caso.
  const resolveApproval = async (tx, { merchantName, categoryId, competenciaOverride, parcelaAtual, parcelaTotal, valor, data, pixCredito, banco, escopo }) => {
    const name = titleCase(merchantName.trim());
    if (!name || !categoryId) return;
    registrarAntesDe(`Aprovar/editar "${merchantName.trim()}"`);
    const pattern = stripParcela(tx.estabelecimento).toLowerCase();
    if (!pattern) return;
    const dataFinal = data || tx.data;
    const bancoFinal = banco || tx.banco;

    const { data: merchant, error: merchErr } = await supabase
      .from("merchants")
      .upsert({ name, category_id: categoryId, user_id: userId }, { onConflict: "name,user_id" })
      .select()
      .single();
    if (merchErr) { setError(merchErr.message); return; }
    setMerchants((prev) => [...prev.filter((m) => m.id !== merchant.id), mapMerchant(merchant)]);

    const { error: patErr } = await supabase
      .from("merchant_patterns")
      .upsert({ pattern, merchant_id: merchant.id, user_id: userId }, { onConflict: "pattern,user_id" });
    if (patErr) { setError(patErr.message); return; }
    setPatterns((prev) => [...prev.filter((p) => p.pattern !== pattern), { pattern, merchantId: merchant.id }]);

    // grava nesta transação específica os valores que você editou (parcela, valor, data, fatura, cartão)
    const origemId = tx.origemId || tx.id;
    const selfUpdate = { status: "categorizado", category_id: categoryId, merchant_id: merchant.id, parcela_atual: parcelaAtual, parcela_total: parcelaTotal, valor, data: dataFinal, banco: bancoFinal, origem_id: origemId, pix_credito: !!pixCredito };
    if (competenciaOverride) selfUpdate.competencia_override = competenciaOverride;
    const { error: selfErr } = await supabase.from("transactions").update(selfUpdate).eq("id", tx.id);
    if (selfErr) { setError(selfErr.message); return; }

    setTransactions((prev) => prev.map((t) => {
      if (t.id === tx.id) {
        return { ...t, status: "categorizado", categoryId, merchantId: merchant.id, parcelaAtual, parcelaTotal, valor, data: dataFinal, banco: bancoFinal, origemId, pixCredito: !!pixCredito, ...(competenciaOverride ? { competenciaOverride } : {}) };
      }
      return t;
    }));

    // Escopo da edição, escolhido no card:
    // - "so_esta": não mexe em mais nenhuma parcela.
    // - "seguintes" (padrão de sempre): categoria/estabelecimento acompanham a série toda; já
    //   data/fatura/número só deslizam a partir da posição original da parcela editada (inclusive).
    // - "todas": categoria/estabelecimento/valor/data/fatura passam a ser os MESMOS em toda a
    //   série, sem deslizar — útil quando o banco jogou todas as parcelas pra uma fatura só
    //   (ex: compra cancelada/estornada).
    const wasApproved = tx.status === "categorizado";
    if (wasApproved && escopo !== "so_esta") {
      const parcelaOriginal = tx.parcelaAtual || parcelaAtual;
      const deltaParcela = parcelaAtual - parcelaOriginal;
      const siblings = transactions.filter((t) => t.id !== tx.id && (t.origemId || t.id) === origemId);
      for (const s of siblings) {
        const seguePraFrente = escopo === "todas" ? true : s.parcelaAtual >= parcelaOriginal;
        const upd = { category_id: categoryId, merchant_id: merchant.id, parcela_total: parcelaTotal, pix_credito: !!pixCredito };
        if (escopo === "todas") {
          upd.valor = valor;
          upd.data = dataFinal;
          if (competenciaOverride) upd.competencia_override = competenciaOverride;
        } else if (seguePraFrente) {
          const novaParcela = s.parcelaAtual + deltaParcela;
          upd.parcela_atual = novaParcela;
          upd.data = dataFinal;
          if (competenciaOverride) upd.competencia_override = addFatura(competenciaOverride, novaParcela - parcelaAtual);
        }
        const { error: sibErr } = await supabase.from("transactions").update(upd).eq("id", s.id);
        if (sibErr) { setError(sibErr.message); }
      }
      if (siblings.length > 0) {
        setTransactions((prev) => prev.map((t) => {
          const s = siblings.find((x) => x.id === t.id);
          if (!s) return t;
          if (escopo === "todas") {
            return {
              ...t, categoryId, merchantId: merchant.id, parcelaTotal, pixCredito: !!pixCredito, valor, data: dataFinal,
              ...(competenciaOverride ? { competenciaOverride } : {}),
            };
          }
          const seguePraFrente = s.parcelaAtual >= parcelaOriginal;
          const novaParcela = seguePraFrente ? s.parcelaAtual + deltaParcela : s.parcelaAtual;
          return {
            ...t, categoryId, merchantId: merchant.id, parcelaTotal, pixCredito: !!pixCredito,
            ...(seguePraFrente ? {
              parcelaAtual: novaParcela, data: dataFinal,
              ...(competenciaOverride ? { competenciaOverride: addFatura(competenciaOverride, novaParcela - parcelaAtual) } : {}),
            } : {}),
          };
        }));
      }
    }
    // gera as parcelas que ainda não existem (passadas e futuras), se for uma compra parcelada.
    // Ancoradas na fatura escolhida (2026-07, 2026-08, 2026-09...), e ligadas a ESSA compra
    // específica (origemId) — assim compras diferentes do mesmo estabelecimento não colidem.
    if (parcelaTotal > 1) {
      const faturaBase = competenciaOverride || competencia({ ...tx, data: dataFinal }, fechamentosFatura);
      const faltantes = [];
      for (let n = 1; n <= parcelaTotal; n++) {
        if (n === parcelaAtual) continue;
        const jaExiste = transactions.some((t) =>
          (t.origemId || t.id) === origemId && t.parcelaAtual === n && t.parcelaTotal === parcelaTotal
        );
        if (!jaExiste) faltantes.push(n);
      }
      if (faltantes.length > 0) {
        const inseridas = [];
        for (const n of faltantes) {
          const row = {
            data: dataFinal,
            estabelecimento: `${name} ${n}/${parcelaTotal}`,
            valor,
            tipo: tx.tipo,
            banco: bancoFinal,
            user_id: userId,
            status: "categorizado",
            category_id: categoryId,
            merchant_id: merchant.id,
            projetada: true,
            parcela_atual: n,
            parcela_total: parcelaTotal,
            origem_id: origemId,
            pix_credito: !!pixCredito,
            competencia_override: addFatura(faturaBase, n - parcelaAtual),
          };
          const { data: inserida, error: projErr } = await supabase.from("transactions").insert(row).select().single();
          if (projErr) { setError(`Parcela ${n}/${parcelaTotal}: ${projErr.message}`); continue; }
          inseridas.push(inserida);
        }
        setTransactions((prev) => [...prev, ...inseridas.map(mapTransaction)]);
      }
    }

    // Compra parcelada (qualquer estabelecimento) OU Pix no Crédito à vista: procura pendentes
    // de OUTROS meses com o mesmo valor mensal exato E o mesmo nome base (sem o "Pix no
    // Crédito -"), pra não juntar por engano duas coisas diferentes que coincidentemente
    // cobram o mesmo valor.
    // - À vista + Pix: essas pendentes são o próprio pagamento se repetindo — aprova todas juntas.
    // - Parcelado: alguns bancos mandam cada mês como uma pendente solta "1/1" (não sabem que é
    //   parcela). As parcelas futuras já foram projetadas automaticamente acima, então essas
    //   pendentes soltas passam a ser redundantes — vão pra lixeira em vez de aprovadas.
    if (parcelaTotal > 1 || pixCredito) {
      const baseNameAlvo = name.toLowerCase();
      const merchantsAtual = [...merchants.filter((m) => m.id !== merchant.id), mapMerchant(merchant)];
      const candidatos = transactions.filter((t) =>
        t.id !== tx.id &&
        t.status !== "categorizado" && t.status !== "excluida" &&
        t.banco === bancoFinal && t.tipo === tx.tipo &&
        t.parcelaTotal === 1 &&
        Math.abs(t.valor - valor) < 0.005 &&
        (
          t.estabelecimento.toLowerCase().includes(pattern) ||
          guessBaseName(t.estabelecimento, merchantsAtual, patterns) === baseNameAlvo
        )
      );
      if (candidatos.length > 0) {
        const ids = candidatos.map((t) => t.id);
        if (parcelaTotal === 1) {
          const { error: pixErr } = await supabase
            .from("transactions")
            .update({ status: "categorizado", category_id: categoryId, merchant_id: merchant.id, parcela_atual: 1, parcela_total: 1, pix_credito: !!pixCredito })
            .in("id", ids);
          if (pixErr) { setError(pixErr.message); return; }
          setTransactions((prev) => prev.map((t) =>
            ids.includes(t.id) ? { ...t, status: "categorizado", categoryId, merchantId: merchant.id, parcelaAtual: 1, parcelaTotal: 1, pixCredito: !!pixCredito } : t
          ));
        } else {
          const agoraAuto = new Date().toISOString();
          const { error: pixErr } = await supabase.from("transactions").update({ status: "excluida", excluida_em: agoraAuto }).in("id", ids);
          if (pixErr) { setError(pixErr.message); return; }
          setTransactions((prev) => prev.map((t) => (ids.includes(t.id) ? { ...t, status: "excluida", statusAnterior: t.status, excluidaEm: agoraAuto } : t)));
        }
      }
    }
  };

  // Devolve um lançamento já aprovado pra fila de aprovação, editável de novo
  const rejectTransaction = async (id) => {
    const { error } = await supabase.from("transactions").update({ status: "pendente_estabelecimento" }).eq("id", id);
    if (error) { setError(error.message); return; }
    setTransactions((prev) => prev.map((t) => (t.id === id ? { ...t, status: "pendente_estabelecimento" } : t)));
  };

  // "Excluir" agora manda pra lixeira em vez de apagar de vez
  const removeTransaction = async (id, escopo = "so_esta") => {
    registrarAntesDe("Excluir transação");
    const tx = transactions.find((t) => t.id === id);
    let ids = [id];
    if (tx && tx.status === "categorizado" && escopo !== "so_esta") {
      const origemIdGroup = tx.origemId || tx.id;
      const relacionadas = transactions.filter((t) =>
        t.id !== tx.id && t.status !== "excluida" && (t.origemId || t.id) === origemIdGroup &&
        (escopo === "todas" || t.parcelaAtual >= tx.parcelaAtual)
      );
      if (relacionadas.length > 0) ids = [id, ...relacionadas.map((t) => t.id)];
    }
    const agora = new Date().toISOString();
    const { error } = await supabase.from("transactions").update({ status: "excluida", excluida_em: agora }).in("id", ids);
    if (error) { setError(error.message); return; }
    setTransactions((prev) => prev.map((t) => (ids.includes(t.id) ? { ...t, status: "excluida", statusAnterior: t.status, excluidaEm: agora } : t)));
  };

  const restoreTransaction = async (id) => {
    registrarAntesDe("Restaurar transação");
    const tx = transactions.find((t) => t.id === id);
    const novoStatus = tx?.statusAnterior || "pendente_estabelecimento";
    const { error } = await supabase.from("transactions").update({ status: novoStatus, excluida_em: null }).eq("id", id);
    if (error) { setError(error.message); return; }
    setTransactions((prev) => prev.map((t) => (t.id === id ? { ...t, status: novoStatus, excluidaEm: null } : t)));
  };

  const purgeTransaction = async (id) => {
    registrarAntesDe("Apagar de vez");
    const { error } = await supabase.from("transactions").delete().eq("id", id);
    if (error) { setError(error.message); return; }
    setTransactions((prev) => prev.filter((t) => t.id !== id));
  };

  const markNotDuplicate = async (ids) => {
    const { error } = await supabase.from("transactions").update({ duplicate_reviewed: true }).in("id", ids);
    if (error) { setError(error.message); return; }
    setTransactions((prev) => prev.map((t) => (ids.includes(t.id) ? { ...t, duplicateReviewed: true } : t)));
  };

  // Só marca/desmarca — não mexe em mais nada
  const toggleConferido = async (id, value) => {
    const { error } = await supabase.from("transactions").update({ conferido: value }).eq("id", id);
    if (error) { setError(error.message); return; }
    setTransactions((prev) => prev.map((t) => (t.id === id ? { ...t, conferido: value } : t)));
  };

  const toggleConferidoEmLote = async (ids, value) => {
    if (ids.length === 0) return;
    const { error } = await supabase.from("transactions").update({ conferido: value }).in("id", ids);
    if (error) { setError(error.message); return; }
    setTransactions((prev) => prev.map((t) => (ids.includes(t.id) ? { ...t, conferido: value } : t)));
  };

  const updateLimit = async (id, value) => {
    const limit = parseFloat(value) || 0;
    setCategories((prev) => prev.map((c) => (c.id === id ? { ...c, limit } : c)));
    const { error } = await supabase.from("categories").update({ limit_value: limit }).eq("id", id);
    if (error) setError(error.message);
  };

  const deletePattern = async (pattern) => {
    const { error } = await supabase.from("merchant_patterns").delete().eq("pattern", pattern);
    if (error) { setError(error.message); return; }
    setPatterns((prev) => prev.filter((p) => p.pattern !== pattern));
  };

  const saveFechamento = async ({ banco, competencia: comp, fechamento }) => {
    const { data, error } = await supabase
      .from("fechamentos_fatura")
      .upsert({ banco, competencia: comp, fechamento, user_id: userId }, { onConflict: "banco,competencia,user_id" })
      .select()
      .single();
    if (error) { setError(error.message); return; }
    setFechamentosFatura((prev) => [...prev.filter((f) => !(f.banco === banco && f.competencia === comp)), mapFechamento(data)]);
  };

  const deleteFechamento = async (id) => {
    const { error } = await supabase.from("fechamentos_fatura").delete().eq("id", id);
    if (error) { setError(error.message); return; }
    setFechamentosFatura((prev) => prev.filter((f) => f.id !== id));
  };

  const logout = () => supabase.auth.signOut();

  if (!loaded) return <div style={{ minHeight: "100vh", background: "#FFF7F8" }}><Root /></div>;

  return (
    <div className={"app" + (secao === "movimentacoes" ? " wide" : "")} data-theme={tema}>
      <Root />
      <header className="header">
        <div className="header-left">
          <button className="icon-btn menu-btn" onClick={() => setMenuAberto((v) => !v)} aria-label="Menu"><Menu size={20} /></button>
          <h1><Mask value="XCore" active={seguro} /></h1>
        </div>
        <div className="header-actions">
          <button className="icon-btn" onClick={desfazer} disabled={undoStack.length === 0} aria-label="Desfazer" title={undoStack.length > 0 ? `Desfazer: ${undoStack[undoStack.length - 1].label}` : "Nada pra desfazer"}>
            <Undo2 size={18} />
          </button>
          <button className="icon-btn" onClick={refazer} disabled={redoStack.length === 0} aria-label="Refazer" title={redoStack.length > 0 ? `Refazer: ${redoStack[redoStack.length - 1].label}` : "Nada pra refazer"}>
            <Redo2 size={18} />
          </button>
          <button className="icon-btn" onClick={() => setTema(tema === "light" ? "dark" : "light")} aria-label="Alternar tema" title={tema === "light" ? "Mudar pra escuro" : "Mudar pra claro"}>
            {tema === "light" ? <Moon size={17} /> : <Sun size={17} />}
          </button>
          <div className="privacy-controls">
            <button
              className={"icon-btn privacy-btn" + (privacyMode !== "normal" ? " active" : "")}
              onClick={() => setPrivacyMode(privacyMode === "normal" ? "privado" : privacyMode === "privado" ? "seguro" : "normal")}
              aria-label="Modo de privacidade"
              title={`Modo atual: ${privacyMode}. Clique pra trocar.`}
            >
              <Shield size={16} /> {privacyMode === "normal" ? "Normal" : privacyMode === "privado" ? "Privado" : "Seguro"}
            </button>
          </div>
          <button className="icon-btn" onClick={() => setShowConta(true)} aria-label="Minha conta" title="Minha conta"><User size={18} /></button>
          <button className="icon-btn" onClick={logout} aria-label="Sair" title="Sair"><LogOut size={18} /></button>
        </div>
      </header>

      {menuAberto && (
        <div className="menu-backdrop" onClick={() => setMenuAberto(false)}>
          <nav className="secao-menu" onClick={(e) => e.stopPropagation()}>
            {[
              { id: "inicio", label: "Início" },
              { id: "investimentos", label: "Investimentos" },
              { id: "planejamento", label: "Planejamento" },
              { id: "movimentacoes", label: "Movimentações" },
              { id: "credito", label: "Crédito" },
              { id: "debito", label: "Débito" },
            ].map((s) => (
              <button key={s.id} className={"secao-menu-item" + (secao === s.id ? " active" : "")} onClick={() => { setSecao(s.id); setMenuAberto(false); }}>
                {s.label}
              </button>
            ))}
          </nav>
        </div>
      )}

      {error && <div className="banner banner-error"><AlertTriangle size={16} /> {error}</div>}

      {secao === "credito" && (
      <>
      <div className="ledger-head" style={{ marginBottom: 8 }}>
        <button className="icon-btn connect-btn" onClick={syncBank} disabled={syncing} aria-label="Sincronizar">
          <RefreshCw size={16} className={syncing ? "spin" : ""} /> {syncing ? "Sincronizando…" : "Sincronizar"}
        </button>
        {syncing && (
          <button className="icon-btn connect-btn" onClick={cancelSync} aria-label="Cancelar sincronização" style={{ color: "var(--danger)", borderColor: "var(--danger)" }}>
            <X size={16} /> Cancelar
          </button>
        )}
        <button className="icon-btn connect-btn" onClick={() => setShowSyncOpcoes(true)} aria-label="Sincronizar período específico" title="Sincronizar só um período/cartão específico">
          <Settings size={14} /> Sincronizar período…
        </button>
        <button className="icon-btn" onClick={() => setShowSettings(true)} aria-label="Configurações de fatura" title="Fechamentos e limpeza"><Settings size={18} /></button>
        <div className="month-nav">
          <button onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))} aria-label="Mês anterior"><ChevronLeft size={18} /></button>
          <span>{monthLabel(cursor)}</span>
          <button onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))} aria-label="Próximo mês"><ChevronRight size={18} /></button>
        </div>
      </div>

      <div className="view-tabs">
        <button className={"tab-btn" + (view === "transacoes" ? " active" : "")} onClick={() => setView("transacoes")}><Mask value="Cartão de Crédito" active={seguro} /></button>
        <button className={"tab-btn" + (view === "lixeira" ? " active" : "")} onClick={() => setView("lixeira")}>Lixeira{excluidas.length > 0 ? ` (${excluidas.length})` : ""}</button>
      </div>

      {view === "transacoes" && duplicateGroups.length > 0 && (
        <section className="duplicates-panel">
          <h2 className="section-title"><AlertTriangle size={16} color="var(--warn)" /> Possíveis duplicidades</h2>
          {duplicateGroups.map((group) => {
            const merch = merchants.find((m) => m.id === group[0].merchantId);
            const cat = categories.find((c) => c.id === group[0].categoryId);
            return (
              <div key={group.map((g) => g.id).join("-")} className="duplicate-group">
                <div className="duplicate-group-head">
                  <strong><Mask value={stripPixPrefix(merch?.name)} active={seguro} /></strong> <span className="of">· <Mask value={cat?.name} active={seguro} /></span>
                  <button className="ignore-link" onClick={() => markNotDuplicate(group.map((g) => g.id))}>Não são duplicatas</button>
                </div>
                {group.map((t) => (
                  <div key={t.id} className="duplicate-item">
                    <span className="tx-date">{t.data.slice(8, 10)}/{t.data.slice(5, 7)}</span>
                    <span>{displayBanco(t.banco)} · {t.tipo}</span>
                    <span className="tx-valor-total"><Mask value={currency(t.valor)} active={hidden} mono /></span>
                    <button className="ledger-remove" onClick={() => removeTransaction(t.id)} aria-label="Excluir" title="Excluir esta"><X size={14} /></button>
                  </div>
                ))}
              </div>
            );
          })}
        </section>
      )}

      {pendingCount > 0 && (
        <div className="banner banner-pending">
          <Inbox size={16} />
          <span>{pendingCount} lançamento(s) esperando aprovação neste mês.</span>
        </div>
      )}

      {syncMsg && <div className="banner banner-pending"><RefreshCw size={16} /> {syncMsg}</div>}

      <div className="ledger-head" style={{ marginBottom: 18 }}>
        {(view === "transacoes" || view === "lixeira") ? (
          <input className="search-input" type="text" placeholder="Buscar por estabelecimento ou valor…" value={search} onChange={(e) => setSearch(e.target.value)} />
        ) : <span />}
        <button className="add-btn" onClick={() => setShowAdd(true)}><Plus size={16} /> <Mask value="Nova transação" active={seguro} /></button>
        <button className="add-btn" onClick={() => setShowImport(true)} style={{ marginLeft: 8 }}><Plus size={16} /> <Mask value="Importar fatura" active={seguro} /></button>
      </div>

      {view === "transacoes" && (
        <div className="subview-tabs">
          <button className={"subtab-btn" + (subView === "mensal" ? " active" : "")} onClick={() => setSubView("mensal")}>Por mês</button>
          <button className={"subtab-btn" + (subView === "geral" ? " active" : "")} onClick={() => setSubView("geral")}>Todos</button>
          {subView === "geral" && Object.values(geralFiltros).some((v) => v.length > 0) && (
            <button className="subtab-btn reset-btn" onClick={resetFiltros} title="Limpar filtros, voltar pra ordenação padrão e mês atual">
              <RotateCcw size={12} /> Redefinir
            </button>
          )}
        </div>
      )}

      {view === "transacoes" && subView === "mensal" && (
        <>
          {search.trim() && (() => {
            const creditoDoMes = monthTx.filter((t) => (t.banco === "Nubank" || t.banco === "Bradesco") && t.tipo === "Crédito" && t.status === "categorizado");
            const achados = creditoDoMes.filter((t) => matchesSearch(t, categories, merchants, search, fechamentosFatura));
            const totalBusca = achados.reduce((s, t) => s + Number(t.valor), 0);
            return (
              <div className="search-summary">
                Busca: <strong><Mask value={currency(totalBusca)} active={hidden} mono /></strong> em {achados.length} transação(ões) neste mês
              </div>
            );
          })()}
          <FaturaTotalCard
            transactions={monthTx.filter((t) => (t.banco === "Nubank" || t.banco === "Bradesco") && t.tipo === "Crédito")}
            hidden={hidden}
            seguro={seguro}
          />
          {[
            { banco: "Nubank", tipo: "Crédito" },
            { banco: "Bradesco", tipo: "Crédito" },
          ].map((g) => (
            <BankGroupSection
              key={g.banco + g.tipo}
              banco={g.banco}
              tipo={g.tipo}
              transactions={monthTx}
              allTransactionsGlobal={transactions}
              categories={categories}
              merchants={merchants}
              patterns={patterns}
              fechamentosFatura={fechamentosFatura}
              search={search}
              hidden={hidden}
              seguro={seguro}
              onApprove={resolveApproval}
              onIgnore={removeTransaction}
              onRevert={rejectTransaction}
              onRemove={removeTransaction}
              onToggleConferido={toggleConferido}
              onToggleConferidoEmLote={toggleConferidoEmLote}
            />
          ))}
        </>
      )}

      {view === "transacoes" && subView === "geral" && (
        <GeralView
          transactions={transactions}
          categories={categories}
          merchants={merchants}
          patterns={patterns}
          fechamentosFatura={fechamentosFatura}
          hidden={hidden}
          seguro={seguro}
          search={search}
          filtros={geralFiltros}
          setFiltros={setGeralFiltros}
          sort={geralSort}
          setSort={setGeralSort}
          onApprove={resolveApproval}
          onIgnore={removeTransaction}
          onRevert={rejectTransaction}
          onRemove={removeTransaction}
        />
      )}

      {view === "lixeira" && (
        <section className="bank-group">
          <div className="group-head"><h2>Lixeira</h2></div>
          {(() => {
            const nomeDe = (t) => merchants.find((m) => m.id === t.merchantId)?.name || t.estabelecimento;
            const opcoes = {
              bancos: [...new Set(excluidas.map((t) => t.banco))].sort(),
              estabs: [...new Set(excluidas.map(nomeDe))].sort(),
              categorias: [...new Set(excluidas.map((t) => t.categoryId))]
                .map((id) => categories.find((c) => c.id === id))
                .filter(Boolean)
                .sort((a, b) => a.name.localeCompare(b.name)),
              datas: [...new Set(excluidas.map((t) => t.data))].sort(),
              faturas: [...new Set(excluidas.map((t) => competencia(t, fechamentosFatura)))].sort(),
            };
            const excluidasF = excluidas.filter((t) => {
              if (!matchesSearch(t, categories, merchants, search, fechamentosFatura)) return false;
              if (lixeiraFiltros.bancos.length && !lixeiraFiltros.bancos.includes(t.banco)) return false;
              if (lixeiraFiltros.categorias.length && !lixeiraFiltros.categorias.includes(t.categoryId)) return false;
              if (lixeiraFiltros.datas.length && !lixeiraFiltros.datas.includes(t.data)) return false;
              if (lixeiraFiltros.faturas.length && !lixeiraFiltros.faturas.includes(competencia(t, fechamentosFatura))) return false;
              if (lixeiraFiltros.estabs.length && !lixeiraFiltros.estabs.includes(nomeDe(t))) return false;
              return true;
            });
            const temFiltro = Object.values(lixeiraFiltros).some((v) => v.length > 0);
            return (
              <>
                <div className="filter-row" style={{ marginBottom: 14 }}>
                  <MultiFilter label="Cartão" options={opcoes.bancos.map((b) => ({ value: b, label: displayBanco(b) }))} selected={lixeiraFiltros.bancos} onChange={(v) => setLixeiraFiltros({ ...lixeiraFiltros, bancos: v })} seguro={seguro} />
                  <MultiFilter label="Datas" options={opcoes.datas.map((d) => ({ value: d, label: `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` }))} selected={lixeiraFiltros.datas} onChange={(v) => setLixeiraFiltros({ ...lixeiraFiltros, datas: v })} seguro={seguro} />
                  <MultiFilter label="Estabelecimentos" options={opcoes.estabs.map((e) => ({ value: e, label: e }))} selected={lixeiraFiltros.estabs} onChange={(v) => setLixeiraFiltros({ ...lixeiraFiltros, estabs: v })} seguro={seguro} />
                  <MultiFilter label="Categorias" options={opcoes.categorias.map((c) => ({ value: c.id, label: c.name }))} selected={lixeiraFiltros.categorias} onChange={(v) => setLixeiraFiltros({ ...lixeiraFiltros, categorias: v })} seguro={seguro} />
                  <MultiFilter label="Faturas" options={opcoes.faturas.map((f) => ({ value: f, label: f }))} selected={lixeiraFiltros.faturas} onChange={(v) => setLixeiraFiltros({ ...lixeiraFiltros, faturas: v })} seguro={seguro} />
                  {temFiltro && <button className="reset-btn" onClick={() => setLixeiraFiltros({ estabs: [], categorias: [], bancos: [], datas: [], faturas: [] })}>Redefinir</button>}
                </div>
                {excluidasF.length === 0 ? (
                  <p className="empty">{search.trim() || temFiltro ? "Nada encontrado." : "Nada na lixeira."}</p>
                ) : (
                  <div className="tx-list">
                    <div className="tx-row tx-row-head" style={{ gridTemplateColumns: "42px 1fr 0.85fr 0.85fr 90px 18px 18px" }}>
                      <span>Data</span><span>Estabelecimento</span><span>Valor Total</span><span>Valor/Mês</span><span>Excluída em</span><span /><span />
                    </div>
                    {[...excluidasF].sort((a, b) => (b.excluidaEm || "").localeCompare(a.excluidaEm || "")).map((t) => {
                      const merch = merchants.find((m) => m.id === t.merchantId);
                      const ex = t.excluidaEm ? new Date(t.excluidaEm) : null;
                      return (
                        <div key={t.id} className="tx-row" style={{ gridTemplateColumns: "42px 1fr 0.85fr 0.85fr 90px 18px 18px" }}>
                          <span className="tx-cell">{t.data.slice(8, 10)}/{t.data.slice(5, 7)}</span>
                          <span className="tx-cell tx-cell-estab"><Mask value={stripPixPrefix(merch?.name || t.estabelecimento)} active={seguro} /></span>
                          <span className="tx-cell tx-cell-mono"><Mask value={currency(t.valor * t.parcelaTotal)} active={hidden} mono /></span>
                          <span className="tx-cell tx-cell-mono"><Mask value={currency(t.valor)} active={hidden} mono /></span>
                          <span className="tx-cell" style={{ fontSize: 10 }}>
                            {ex ? `${String(ex.getDate()).padStart(2, "0")}/${String(ex.getMonth() + 1).padStart(2, "0")}/${String(ex.getFullYear()).slice(2)} ${String(ex.getHours()).padStart(2, "0")}:${String(ex.getMinutes()).padStart(2, "0")}` : "—"}
                          </span>
                          <button className="ledger-remove" onClick={() => restoreTransaction(t.id)} aria-label="Restaurar" title="Restaurar"><RotateCcw size={14} /></button>
                          <button className="ledger-remove" onClick={() => purgeTransaction(t.id)} aria-label="Apagar de vez" title="Apagar de vez"><X size={14} /></button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            );
          })()}
        </section>
      )}
      </>
      )}

      {secao === "planejamento" && (
        <section className="groups">
          <div className="month-nav" style={{ marginBottom: 14 }}>
            <button onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))} aria-label="Mês anterior"><ChevronLeft size={18} /></button>
            <span>{monthLabel(cursor)}</span>
            <button onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))} aria-label="Próximo mês"><ChevronRight size={18} /></button>
          </div>
          {Object.entries(GROUPS).map(([key, meta]) => (
            <div key={key} className="group-card" style={{ "--group-color": meta.color }}>
              <div className="group-head">
                <span className="dot" />
                <h2>{meta.label}</h2>
                <span className="group-total"><Mask value={currency(totals[key].spent)} active={hidden} mono /> <span className="of">/ <Mask value={currency(totals[key].planned)} active={hidden} mono /></span></span>
              </div>
              <div className="cat-list">
                {categories.filter((c) => c.group === key).map((c) => {
                  const spent = spentByCategory[c.id] || 0;
                  const pct = c.limit > 0 ? Math.min(100, (spent / c.limit) * 100) : 0;
                  const over = c.limit > 0 && spent > c.limit;
                  return (
                    <div key={c.id} className="cat-row">
                      <div className="cat-row-top">
                        <span className="cat-name"><Mask value={c.name} active={seguro} /></span>
                        <span className={"cat-values" + (over ? " over" : "")}>
                          <Mask value={currency(spent)} active={hidden} mono /> <span className="of">/</span>
                          <input className="limit-input" type="number" value={c.limit} onChange={(e) => updateLimit(c.id, e.target.value)} />
                        </span>
                      </div>
                      <div className="cat-bar"><div className="cat-bar-fill" style={{ width: `${pct}%`, background: over ? "var(--warn)" : "var(--group-color)" }} /></div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </section>
      )}

      {secao === "inicio" && (() => {
        // Crédito mostra a fatura do mês SEGUINTE ao selecionado — é a que está acumulando os
        // gastos feitos agora (uma compra de setembro vira fatura de outubro). Débito, quando
        // existir, reflete o mês selecionado direto, sem esse deslocamento.
        const competenciaCredito = addFatura(monthKey(cursor), 1);
        const creditoMes = transactions.filter((t) => (t.banco === "Nubank" || t.banco === "Bradesco") && t.tipo === "Crédito" && t.status !== "excluida" && competencia(t, fechamentosFatura) === competenciaCredito);
        const resumoCredito = calcularResumoFatura(creditoMes);
        const plannedTotal = totals.essenciais.planned + totals.extras.planned;
        const creditoGasto = resumoCredito.totalFatura;
        const debitoGasto = 0; // ainda não temos dado de débito
        const totalGeralGasto = creditoGasto + debitoGasto;
        const limiteDisponivel = plannedTotal - creditoGasto;
        const pctExecutadoCredito = plannedTotal > 0 ? Math.min(999, (creditoGasto / plannedTotal) * 100) : 0;

        // uma linha por COMPRA (não por parcela) — pega o valor total (valor × parcelaTotal,
        // que é o mesmo em qualquer parcela da série) de cada compra que ainda tem parcela
        // programada em aberto, contando só uma vez por compra. Também separa quanto já foi
        // pago (parcelas cuja fatura já passou ou é a atual) de quanto ainda falta.
        const seriesAbertas = new Map();
        transactions.forEach((t) => {
          if (t.status !== "categorizado" || t.parcelaTotal <= 1 || t.parcelaAtual <= 1) return;
          const chave = t.origemId || t.id;
          if (!seriesAbertas.has(chave)) seriesAbertas.set(chave, { banco: t.banco, valor: Number(t.valor), parcelaTotal: t.parcelaTotal });
        });
        let totalParceladoGeral = 0, totalPagoGeral = 0, totalFaltaGeral = 0;
        const totalParceladoPorBanco = {};
        const totalPagoPorBanco = {};
        const totalFaltaPorBanco = {};
        seriesAbertas.forEach((info, chave) => {
          const valorTotalCompra = info.valor * info.parcelaTotal;
          const parcelasDaSerie = transactions.filter((t) => t.status === "categorizado" && (t.origemId || t.id) === chave);
          const pago = parcelasDaSerie.filter((t) => competencia(t, fechamentosFatura) <= currentMonth).reduce((s, t) => s + Number(t.valor), 0);
          const falta = valorTotalCompra - pago;
          totalParceladoGeral += valorTotalCompra;
          totalPagoGeral += pago;
          totalFaltaGeral += falta;
          totalParceladoPorBanco[info.banco] = (totalParceladoPorBanco[info.banco] || 0) + valorTotalCompra;
          totalPagoPorBanco[info.banco] = (totalPagoPorBanco[info.banco] || 0) + pago;
          totalFaltaPorBanco[info.banco] = (totalFaltaPorBanco[info.banco] || 0) + falta;
        });
        const qtdParceladoGeral = seriesAbertas.size;
        const pctPagoGeral = totalParceladoGeral > 0 ? (totalPagoGeral / totalParceladoGeral) * 100 : 0;

        // Evolução: usa as datas reais das transações NOVAS (parcela 1) dessa fatura de
        // crédito — não o mês calendário. Como a fatura de outubro nasce dos gastos de
        // setembro (às vezes começando ainda em finais de agosto, dependendo do fechamento
        // de cada cartão), o período real pode cruzar dois meses — por isso a linha do tempo
        // segue as datas de verdade das compras, não uma grade fixa de 1 a 30/31.
        // Parcelas programadas (continuação de compras antigas) ficam de fora, porque a data
        // delas é sempre a da compra original, não representa nada "novo" nesse período.
        const novasPositivas = resumoCredito.novas.filter((t) => Number(t.valor) > 0);
        let gastoPorDia = [];
        if (novasPositivas.length > 0) {
          const datas = novasPositivas.map((t) => t.data).sort();
          const dataMin = datas[0], dataMax = datas[datas.length - 1];
          let cursorDia = new Date(dataMin + "T00:00:00");
          const fimDia = new Date(dataMax + "T00:00:00");
          while (cursorDia <= fimDia) {
            const dataStr = `${cursorDia.getFullYear()}-${String(cursorDia.getMonth() + 1).padStart(2, "0")}-${String(cursorDia.getDate()).padStart(2, "0")}`;
            const soma = novasPositivas.filter((t) => t.data === dataStr).reduce((s, t) => s + Number(t.valor) * t.parcelaTotal, 0);
            gastoPorDia.push({ dia: `${String(cursorDia.getDate()).padStart(2, "0")}/${String(cursorDia.getMonth() + 1).padStart(2, "0")}`, diaNum: cursorDia.getDate(), valor: soma });
            cursorDia.setDate(cursorDia.getDate() + 1);
          }
        }
        const maxGastoDia = Math.max(1, ...gastoPorDia.map((d) => d.valor));

        return (
          <>
            <div className="month-nav" style={{ marginBottom: 16 }}>
              <button onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))} aria-label="Mês anterior"><ChevronLeft size={18} /></button>
              <span>{monthLabel(cursor)}</span>
              <button onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))} aria-label="Próximo mês"><ChevronRight size={18} /></button>
            </div>

            {pendingTotalCount > 0 && (
              <div className="banner banner-pending" style={{ cursor: "pointer" }} onClick={() => { setSecao("credito"); setView("transacoes"); }}>
                <Inbox size={16} /> Você tem {pendingTotalCount} transação(ões) pendente(s) de aprovação
              </div>
            )}

            {/* STATUS GERAL */}
            <section className="bank-group">
              <div className="group-head"><h2>Status geral</h2></div>

              <div className="status-geral-item" style={{ marginBottom: 16 }}>
                <span className="status-geral-label">Total geral</span>
                <span className="status-geral-valor"><Mask value={currency(totalGeralGasto)} active={hidden} mono /></span>
              </div>

              <div className="status-bloco">
                <p className="modal-hint" style={{ margin: "0 0 6px", fontWeight: 700 }}>Crédito — fatura de {monthLabel(new Date(competenciaCredito + "-01T00:00:00"))}</p>
                <div className="status-geral-grid">
                  <div className="status-geral-item">
                    <span className="status-geral-label">Total gasto</span>
                    <span className="status-geral-valor" style={{ fontSize: 18 }}><Mask value={currency(creditoGasto)} active={hidden} mono /></span>
                  </div>
                  <div className="status-geral-item">
                    <span className="status-geral-label">Limite disponível</span>
                    <span className="status-geral-valor" style={{ fontSize: 18, color: limiteDisponivel < 0 ? "var(--danger)" : "var(--ok)" }}><Mask value={currency(limiteDisponivel)} active={hidden} mono /></span>
                  </div>
                </div>
                <div className="cat-bar" style={{ marginTop: 10 }}>
                  <div className="cat-bar-fill" style={{ width: `${Math.min(100, pctExecutadoCredito)}%`, background: pctExecutadoCredito > 100 ? "var(--danger)" : "var(--gold)" }} />
                </div>
                <p className="modal-hint" style={{ marginTop: 6 }}>{pctExecutadoCredito.toFixed(0)}% do planejado (<Mask value={currency(plannedTotal)} active={hidden} mono />)</p>
              </div>

              <div className="status-bloco" style={{ marginTop: 16 }}>
                <p className="modal-hint" style={{ margin: "0 0 6px", fontWeight: 700 }}>Débito</p>
                <div className="status-geral-grid">
                  <div className="status-geral-item">
                    <span className="status-geral-label">Total gasto</span>
                    <span className="status-geral-valor" style={{ fontSize: 18 }}><Mask value={currency(debitoGasto)} active={hidden} mono /></span>
                  </div>
                  <div className="status-geral-item">
                    <span className="status-geral-label">Saldo disponível</span>
                    <span className="status-geral-valor" style={{ fontSize: 18 }}>—</span>
                  </div>
                </div>
                <p className="empty" style={{ margin: "8px 0 0" }}>Em breve — ainda vamos montar essa parte.</p>
              </div>
            </section>

            {/* GASTOS DO MÊS */}
            <section className="bank-group">
              <div className="group-head">
                <h2>Gastos do mês</h2>
                <span className="group-total"><Mask value={currency(resumoCredito.totalFatura)} active={hidden} mono /></span>
              </div>
              <p className="modal-hint" style={{ margin: "0 0 8px" }}>
                Crédito — fatura de {monthLabel(new Date(competenciaCredito + "-01T00:00:00"))}
              </p>
              {["Nubank", "Bradesco"].map((banco) => (
                <CartaoResumoLinha key={banco} banco={banco} txs={creditoMes.filter((t) => t.banco === banco)} hidden={hidden} seguro={seguro} />
              ))}
              <button className="link-btn" onClick={() => { setSecao("credito"); setView("transacoes"); }}>Ver fatura completa do mês →</button>

              <p className="modal-hint" style={{ margin: "16px 0 8px" }}>Débito — {monthLabel(cursor)}</p>
              <p className="empty" style={{ margin: "0 0 8px" }}>Em breve — ainda vamos montar essa parte.</p>
              <button className="link-btn" onClick={() => setSecao("debito")}>Ver fatura completa do mês →</button>
            </section>

            {qtdParceladoGeral > 0 && (
              <section className="bank-group">
                <div className="group-head">
                  <h2>Gastos parcelados</h2>
                  <span className="group-total"><Mask value={currency(totalParceladoGeral)} active={hidden} mono /></span>
                </div>
                <p className="modal-hint" style={{ margin: "0 0 10px" }}>{qtdParceladoGeral} compra(s) em aberto, valor total de cada uma</p>

                <div className="status-geral-grid" style={{ marginBottom: 10 }}>
                  <div className="status-geral-item">
                    <span className="status-geral-label">Já pago</span>
                    <span className="status-geral-valor" style={{ fontSize: 16, color: "var(--ok)" }}><Mask value={currency(totalPagoGeral)} active={hidden} mono /></span>
                  </div>
                  <div className="status-geral-item">
                    <span className="status-geral-label">Falta pagar</span>
                    <span className="status-geral-valor" style={{ fontSize: 16 }}><Mask value={currency(totalFaltaGeral)} active={hidden} mono /></span>
                  </div>
                </div>
                <div className="cat-bar" style={{ marginBottom: 6 }}>
                  <div className="cat-bar-fill" style={{ width: `${Math.min(100, pctPagoGeral)}%`, background: "var(--ok)" }} />
                </div>
                <p className="modal-hint" style={{ margin: "0 0 14px" }}>{pctPagoGeral.toFixed(0)}% já pago · {(100 - pctPagoGeral).toFixed(0)}% falta</p>

                {Object.entries(totalParceladoPorBanco).map(([banco, valor]) => (
                  <div key={banco} style={{ marginBottom: 10 }}>
                    <div className="cat-row-top">
                      <span className="cat-name"><Mask value={displayBanco(banco)} active={seguro} /></span>
                      <span className="cat-values"><Mask value={currency(valor)} active={hidden} mono /></span>
                    </div>
                    <p className="modal-hint" style={{ margin: "2px 0 0" }}>
                      Pago <Mask value={currency(totalPagoPorBanco[banco] || 0)} active={hidden} mono /> · Falta <Mask value={currency(totalFaltaPorBanco[banco] || 0)} active={hidden} mono />
                    </p>
                  </div>
                ))}
              </section>
            )}

            {/* GASTOS POR CATEGORIA */}
            <section className="bank-group">
              <div className="group-head"><h2>Gastos por categoria</h2></div>
              {Object.entries(GROUPS).map(([key, meta]) => (
                <GrupoLinha
                  key={key}
                  meta={meta}
                  spent={totals[key].spent}
                  planned={totals[key].planned}
                  categoriasDoGrupo={categories.filter((c) => c.group === key)}
                  spentByCategory={spentByCategory}
                  categorizadas={categorizadas}
                  merchants={merchants}
                  hidden={hidden}
                  seguro={seguro}
                />
              ))}
            </section>

            <section className="bank-group">
              <div className="group-head"><h2>Evolução — fatura de crédito de {monthLabel(new Date(competenciaCredito + "-01T00:00:00"))}</h2></div>
              <GraficoLinha dados={gastoPorDia} maxValor={maxGastoDia} />
            </section>

            <section className="bank-group">
              <div className="group-head"><h2>Patrimônio líquido</h2></div>
              <p className="empty" style={{ margin: 0 }}>Em breve — você ainda vai me dizer de onde puxar esse dado.</p>
            </section>
          </>
        );
      })()}

      {secao === "debito" && (
        <section className="bank-group"><div className="group-head"><h2>Débito</h2></div><p className="empty" style={{ margin: 0 }}>Em breve — essa seção ainda vai ser construída.</p></section>
      )}
      {secao === "movimentacoes" && <MovimentacoesPage userId={userId} hidden={hidden} />}
      {secao === "investimentos" && (
        <section className="bank-group"><div className="group-head"><h2>Investimentos</h2></div><p className="empty" style={{ margin: 0 }}>Em breve — essa seção ainda vai ser construída.</p></section>
      )}

      {showConta && (
        <div className="modal-backdrop" onClick={() => setShowConta(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head"><h3>Minha conta</h3><button onClick={() => setShowConta(false)}><X size={18} /></button></div>
            <ContaForm />
            <p className="modal-hint" style={{ marginTop: 14 }}>Bancos conectados</p>
            {bankItems.length === 0 ? (
              <p className="empty" style={{ margin: 0 }}>Nenhum banco conectado ainda.</p>
            ) : (
              <div className="banco-conectado-list">
                {bankItems.map((b) => (
                  <div key={b.id} className="banco-conectado-item"><Landmark size={15} /> {b.institution}</div>
                ))}
              </div>
            )}
            <button className="icon-btn connect-btn" onClick={connectBank} disabled={connecting} style={{ marginTop: 10 }}>
              <Landmark size={16} /> {connecting ? "Conectando…" : "Conectar mais um banco"}
            </button>
          </div>
        </div>
      )}

      {showAdd && <AddRawModal tipos={TIPOS} bancos={BANCOS} categories={categories} fechamentosFatura={fechamentosFatura} onClose={() => setShowAdd(false)} onSave={addRawTransaction} />}
      {showImport && (
        <ImportModal
          categories={categories}
          bancos={BANCOS.filter((b) => b !== "Itaú")}
          tipos={TIPOS}
          userId={userId}
          setError={setError}
          onClose={() => setShowImport(false)}
          onImported={async (inseridas) => {
            registrarAntesDe(`Importar fatura (${inseridas.length} transações)`);
            setTransactions((prev) => [...inseridas.map(mapTransaction), ...prev]);
            const { data: merch } = await supabase.from("merchants").select("*").order("name");
            if (merch) setMerchants(merch.map(mapMerchant));
            setShowImport(false);
          }}
        />
      )}
      {showSettings && (
        <SettingsModal fechamentosFatura={fechamentosFatura} onSaveFechamento={saveFechamento} onDeleteFechamento={deleteFechamento} merchants={merchants} patterns={patterns} categories={categories} onDeletePattern={deletePattern} onClose={() => setShowSettings(false)} />
      )}
      {showSyncOpcoes && (
        <SyncOpcoesModal onClose={() => setShowSyncOpcoes(false)} onSync={(opcoes) => syncBank(opcoes)} />
      )}
    </div>
  );
}

// ───────────────────────── Movimentações ─────────────────────────
// Página no estilo da aba MOV da planilha: um bloco por mês (fechado por padrão, só o mês
// atual abre sozinho), linhas editáveis com saldo corrido. À esquerda fica o cenário
// "Planejado" (100% editável) e à direita o "Real" (com Fatura fechada / Pagamento).

const MOV_TIPOS = [
  { id: "renda", label: "RENDA", sinal: 1 },
  { id: "emprestimo", label: "EMPRÉSTIMO", sinal: 1 },
  { id: "pagamento", label: "PAGAMENTO", sinal: -1 },
];
const MOV_SINAL = { renda: 1, emprestimo: 1, pagamento: -1 };
const MOV_REFERENCIAS_BASE = [
  "Bado", "Braslive", "Gás", "UVA", "Samsung", "Luz", "IPTU 0.073.871-6",
  "NuBank", "Débitos", "Bradesco", "Internet", "Condomínio",
];
// Linhas que todo mês já nasce preenchido (dia = dia do mês; null = sem data, "-")
const MOV_PADRAO = [
  { dia: 2, movimento: "emprestimo", referencia: "Bado" },
  { dia: 2, movimento: "renda", referencia: "Braslive" },
  { dia: 5, movimento: "pagamento", referencia: "Gás" },
  { dia: 5, movimento: "pagamento", referencia: "UVA" },
  { dia: 7, movimento: "pagamento", referencia: "Samsung" },
  { dia: 8, movimento: "pagamento", referencia: "Luz" },
  { dia: 8, movimento: "pagamento", referencia: "IPTU 0.073.871-6" },
  { dia: 9, movimento: "pagamento", referencia: "NuBank" },
  { dia: null, movimento: "pagamento", referencia: "Débitos" },
  { dia: 10, movimento: "pagamento", referencia: "Bradesco" },
  { dia: 10, movimento: "pagamento", referencia: "Internet" },
  { dia: 10, movimento: "pagamento", referencia: "Condomínio" },
];
const MOV_MESES_NOMES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const MOV_CENARIOS = ["planejado", "real"];

// Dados da aba MOV da planilha FINANCEIRO - 2026 (dez/2025 a dez/2026), usados para preencher o Real.
// Cada linha: [dia (null = sem data), movimento, referência, valor, pago(1/0)]
const MOV_HISTORICO = {
  "2025-12": [[1, "emprestimo", "Bado", 8000.0, 0], [1, "pagamento", "Personal", 550.0, 0], [3, "pagamento", "Bradesco", 3481.4, 0], [3, "pagamento", "NuBank", 483.22, 0], [5, "pagamento", "Gás", 69.2, 0], [7, "pagamento", "Samsung", 0.0, 0], [null, "pagamento", "Débitos", 300.0, 0], [8, "pagamento", "Luz", 234.65, 0], [10, "pagamento", "Internet", 358.29, 0], [10, "pagamento", "Condomínio", 1900.94, 0]],
  "2026-01": [[2, "emprestimo", "Bado", 6000.0, 0], [3, "pagamento", "Bradesco", 5706.46, 0], [3, "pagamento", "NuBank", 545.71, 0], [5, "renda", "ORB Music", 3326.23, 0], [5, "pagamento", "Gás", 69.18, 0], [5, "pagamento", "UVA", 124.98, 0], [6, "pagamento", "UVA", 141.65, 0], [7, "pagamento", "Samsung", 0.0, 0], [null, "pagamento", "Débitos", 300.0, 0], [8, "pagamento", "Luz", 333.9, 0], [10, "pagamento", "Internet", 358.29, 0], [10, "pagamento", "Condomínio", 1689.9, 0]],
  "2026-02": [[2, "emprestimo", "Bado", 6600.0, 0], [3, "pagamento", "Bradesco", 6986.11, 0], [9, "pagamento", "NuBank", 732.56, 0], [5, "renda", "ORB Music", 3561.02, 0], [5, "pagamento", "Gás", 69.16, 0], [5, "pagamento", "UVA", 124.98, 0], [7, "pagamento", "Samsung", 0.0, 0], [null, "pagamento", "Débitos", 300.0, 0], [8, "pagamento", "Luz", 426.64, 0], [10, "pagamento", "Internet", 358.28, 0], [10, "pagamento", "Condomínio", 1753.73, 0]],
  "2026-03": [[2, "emprestimo", "Bado", 8000.0, 0], [3, "pagamento", "Bradesco", 5388.17, 0], [5, "renda", "ORB Music", 3733.5, 0], [5, "pagamento", "Gás", 69.14, 0], [5, "pagamento", "UVA", 124.98, 0], [7, "pagamento", "Samsung", 0.0, 0], [8, "pagamento", "Luz", 305.04, 0], [9, "pagamento", "NuBank", 2874.96, 0], [null, "pagamento", "Débitos", 300.0, 0], [10, "pagamento", "Internet", 358.29, 0], [10, "pagamento", "Condomínio", 1812.56, 0], [11, "pagamento", "Biquini de Fita", 238.48, 0], [11, "renda", "Jade + Unk", 393.8, 0]],
  "2026-04": [[2, "emprestimo", "Bado", 8000.0, 0], [5, "renda", "ORB Music", 3733.5, 0], [5, "pagamento", "Gás", 67.79, 0], [5, "pagamento", "UVA", 127.6, 0], [7, "pagamento", "Samsung", 0.0, 0], [8, "pagamento", "Luz", 326.57, 0], [8, "pagamento", "IPTU 0.073.871-6", 353.08, 0], [9, "pagamento", "NuBank", 2624.19, 0], [null, "pagamento", "Débitos", 0.0, 0], [10, "pagamento", "Bradesco", 6054.43, 0], [10, "pagamento", "Internet", 364.35, 0], [10, "pagamento", "Condomínio", 1866.32, 0]],
  "2026-05": [[2, "emprestimo", "Bado", 7500.0, 0], [5, "renda", "ORB Music", 3824.05, 0], [5, "pagamento", "Gás", 66.04, 0], [5, "pagamento", "UVA", 124.98, 0], [7, "pagamento", "Samsung", 0.0, 0], [8, "pagamento", "Luz", 429.26, 0], [8, "pagamento", "IPTU 0.073.871-6", 339.5, 0], [9, "pagamento", "NuBank", 5251.0, 0], [null, "pagamento", "Débitos", 300.0, 0], [10, "pagamento", "Bradesco", 2466.93, 0], [10, "pagamento", "Internet", 358.29, 0], [10, "pagamento", "Condomínio", 1907.45, 0]],
  "2026-06": [[2, "emprestimo", "Bado", 7600.0, 0], [5, "renda", "ORB Music", 3738.77, 0], [5, "pagamento", "Gás", 67.48, 0], [5, "pagamento", "UVA", 124.98, 0], [7, "pagamento", "Samsung", 0.0, 0], [8, "pagamento", "Luz", 325.43, 0], [8, "pagamento", "IPTU 0.073.871-6", 339.5, 0], [9, "pagamento", "NuBank", 5804.09, 1], [null, "pagamento", "Débitos", 300.0, 0], [10, "pagamento", "Bradesco", 2224.91, 1], [10, "pagamento", "Internet", 358.29, 0], [10, "pagamento", "Condomínio", 1896.31, 0]],
  "2026-07": [[2, "emprestimo", "Bado", 7666.0, 0], [5, "renda", "ORB Music", 5120.51, 0], [5, "pagamento", "Gás", 67.29, 0], [5, "pagamento", "UVA", 124.98, 0], [7, "pagamento", "Samsung", 0.0, 0], [8, "pagamento", "Luz", 315.69, 0], [8, "pagamento", "IPTU 0.073.871-6", 339.5, 0], [9, "pagamento", "NuBank", 4011.9, 1], [null, "pagamento", "Débitos", 460.0, 0], [10, "pagamento", "Bradesco", 3687.09, 1], [10, "pagamento", "Internet", 360.33, 0], [10, "pagamento", "Condomínio", 1839.48, 0]],
  "2026-08": [[2, "emprestimo", "Bado", 6200.0, 0], [2, "renda", "ORB Music", 4994.5, 0], [5, "pagamento", "Gás", 67.39, 0], [5, "pagamento", "UVA", 127.52, 0], [7, "pagamento", "Samsung", 0.0, 0], [8, "pagamento", "Luz", 370.68, 0], [8, "pagamento", "IPTU 0.073.871-6", 0.0, 0], [9, "pagamento", "NuBank", 4303.14, 1], [null, "pagamento", "Débitos", 0.0, 0], [10, "pagamento", "Bradesco", 4211.88, 1], [10, "pagamento", "Internet", 361.58, 0], [10, "pagamento", "Condomínio", 1785.03, 0]],
  "2026-09": [[2, "emprestimo", "Bado", 6800.0, 0], [2, "renda", "ORB Music", 4994.51, 0], [5, "pagamento", "Gás", 66.72, 1], [5, "pagamento", "UVA", 124.98, 1], [7, "pagamento", "Samsung", 0.0, 1], [8, "pagamento", "Luz", 298.45, 1], [8, "pagamento", "IPTU 0.073.871-6", 0.0, 0], [9, "pagamento", "NuBank", 5193.49, 1], [null, "pagamento", "Débitos", 0.0, 1], [10, "pagamento", "Bradesco", 3977.88, 1], [10, "pagamento", "Internet", 361.58, 1], [10, "pagamento", "Condomínio", 1889.87, 0]],
  "2026-10": [[2, "emprestimo", "Bado", 10000.0, 0], [2, "renda", "ORB Music", 11846.51, 0], [5, "pagamento", "Gás", 68.8, 1], [5, "pagamento", "UVA", 127.6, 1], [7, "pagamento", "Samsung", 0.0, 1], [8, "pagamento", "Luz", 272.0, 1], [8, "pagamento", "IPTU 0.073.871-6", 719.74, 1], [9, "pagamento", "NuBank", 6668.06, 1], [null, "pagamento", "Débitos", 0.0, 0], [10, "pagamento", "Bradesco", 5204.26, 1], [10, "pagamento", "Internet", 377.92, 1], [10, "pagamento", "Condomínio", 1776.44, 1]],
  "2026-11": [[2, "emprestimo", "Bado", 0.0, 0], [2, "renda", "Braslive", 6500.0, 0], [5, "pagamento", "Gás", 68.06, 1], [5, "pagamento", "UVA", 127.6, 0], [7, "pagamento", "Samsung", 0.0, 0], [8, "pagamento", "Luz", 361.7, 1], [8, "pagamento", "IPTU 0.073.871-6", 0.0, 0], [9, "pagamento", "NuBank", 5841.82, 0], [null, "pagamento", "Débitos", 0.0, 0], [10, "pagamento", "Bradesco", 7353.68, 0], [10, "pagamento", "Internet", 377.92, 0], [10, "pagamento", "Condomínio", 1723.05, 0]],
  "2026-12": [[2, "emprestimo", "Bado", 0.0, 0], [2, "renda", "Braslive", 6500.0, 0], [5, "pagamento", "Gás", 69.56, 0], [5, "pagamento", "UVA", 127.6, 0], [7, "pagamento", "Samsung", 0.0, 0], [8, "pagamento", "Luz", 414.14, 0], [8, "pagamento", "IPTU 0.073.871-6", 366.66, 0], [9, "pagamento", "NuBank", 4786.17, 0], [null, "pagamento", "Débitos", 200.0, 0], [10, "pagamento", "Bradesco", 6201.64, 0], [10, "pagamento", "Internet", 377.92, 0], [10, "pagamento", "Condomínio", 2123.38, 0]],
};
const MOV_SALDOS_INICIAIS = {"2025-12": 147.65, "2026-01": 584.49, "2026-02": 766.57, "2026-03": 0.0, "2026-04": 394.89, "2026-05": 0.0, "2026-06": 180.59, "2026-07": 0.0, "2026-08": 0.0, "2026-09": 0.0, "2026-10": 0.0, "2026-12": 0.0};

const mapMov = (r) => ({
  id: r.id, cenario: r.cenario, mes: r.mes, ordem: r.ordem, data: r.data,
  movimento: r.movimento, referencia: r.referencia || "", valor: Number(r.valor) || 0,
  fechada: !!r.fechada, pago: !!r.pago,
});

// aceita "1.234,56", "1234,56", "1234.56" e somas/subtrações simples tipo "3486,08-4,68"
function parseValorMov(texto) {
  const t = String(texto).replace(/\s/g, "").replace(/^=/, "");
  if (!t) return 0;
  const termos = t.match(/[+-]?[^+-]+/g);
  if (!termos) return NaN;
  let soma = 0;
  for (const termo of termos) {
    const limpo = termo.includes(",") ? termo.replace(/\./g, "").replace(",", ".") : termo;
    const n = Number(limpo);
    if (Number.isNaN(n)) return NaN;
    soma += n;
  }
  return Math.round(soma * 100) / 100;
}
const formatValorMov = (n) =>
  (Number(n) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const dataParaTexto = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : "-");
// devolve "YYYY-MM-DD", null (sem data) ou undefined (texto inválido)
function textoParaData(texto, mes) {
  const t = texto.trim();
  if (!t || t === "-") return null;
  const m = t.match(/^(\d{1,2})(?:\s*[/.]\s*(\d{1,2}))?(?:\s*[/.]\s*(\d{2,4}))?$/);
  if (!m) return undefined;
  const dia = Number(m[1]);
  const mesNum = m[2] ? Number(m[2]) : Number(mes.slice(5, 7));
  const ano = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : Number(mes.slice(0, 4));
  const d = new Date(ano, mesNum - 1, dia);
  if (d.getFullYear() !== ano || d.getMonth() !== mesNum - 1 || d.getDate() !== dia) return undefined;
  return `${ano}-${String(mesNum).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

// A ordem das linhas é a que você montar (setinhas ▲▼ movem a linha); linhas novas entram no fim.
const ordenarMov = (linhas) => [...linhas].sort((a, b) => a.ordem - b.ordem);

function MovCampo({ value, onCommit, disabled, className = "", placeholder }) {
  const [rascunho, setRascunho] = useState(null);
  const cancelado = useRef(false);
  return (
    <input
      className={"mov-input " + className}
      value={rascunho ?? value}
      disabled={disabled}
      placeholder={placeholder}
      onFocus={(e) => { cancelado.current = false; setRascunho(value); e.target.select(); }}
      onChange={(e) => setRascunho(e.target.value)}
      onBlur={() => {
        if (!cancelado.current && rascunho !== null && rascunho !== value) onCommit(rascunho);
        setRascunho(null);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") { cancelado.current = true; e.currentTarget.blur(); }
      }}
    />
  );
}

function MovReferencia({ value, opcoes, onChange, disabled }) {
  const [novo, setNovo] = useState(false);
  const [texto, setTexto] = useState("");
  const cancelado = useRef(false);
  const confirmar = () => {
    const t = texto.trim();
    if (!cancelado.current && t) onChange(t);
    setNovo(false);
  };
  if (novo) {
    return (
      <input
        className="mov-input"
        autoFocus
        placeholder="Nova referência"
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        onBlur={confirmar}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") { cancelado.current = true; e.currentTarget.blur(); }
        }}
      />
    );
  }
  return (
    <select
      className="mov-input"
      value={value}
      disabled={disabled}
      onChange={(e) => {
        if (e.target.value === "__nova__") { cancelado.current = false; setTexto(""); setNovo(true); }
        else onChange(e.target.value);
      }}
    >
      {!value && <option value="">Selecione…</option>}
      {opcoes.map((o) => <option key={o} value={o}>{o}</option>)}
      <option value="__nova__">＋ Nova referência…</option>
    </select>
  );
}

function MovTabela({ cenario, mes, dados, opcoes, onUpdate, onAdd, onDelete, onMover, onSaldoInicial }) {
  const real = cenario === "real";
  return (
    <div className={"mov-painel" + (real ? " real" : "")}>
      <div className="mov-scroll">
        <div className={"mov-grid mov-cabecalho" + (real ? " real" : "")}>
          <span /><span>DATA</span><span>MOVIMENTO</span><span>REFERÊNCIA</span><span className="dir">VALOR</span><span className="dir">SALDO</span>{real ? <span className="mov-cab-acoes" title="Fatura fechada · Pagamento">FAT · PAGO</span> : <span />}
        </div>
        <div className={"mov-grid mov-abertura" + (real ? " real" : "")}>
          <span className="mov-abertura-label" style={{ gridColumn: "1 / span 5" }}>
            Saldo inicial{dados.temOverride ? "" : " (vem do mês anterior)"}
            {dados.temOverride && (
              <button type="button" className="mov-link" onClick={() => onSaldoInicial(null)}>voltar ao automático</button>
            )}
          </span>
          <MovCampo
            className="dir mov-num"
            value={formatValorMov(dados.abertura)}
            onCommit={(t) => { const n = parseValorMov(t); if (!Number.isNaN(n)) onSaldoInicial(n); }}
          />
          <span />
        </div>
        {dados.linhas.map(({ r, saldo }, idx) => {
          const travada = real && r.fechada;
          return (
            <div key={r.id} className={"mov-grid mov-linha" + (real ? " real" : "") + (travada ? " travada" : "") + (r.pago ? " paga" : "")}>
              <span className="mov-mover">
                <button type="button" disabled={idx === 0} onClick={() => onMover(r.id, -1)} title="Subir linha" aria-label="Subir linha"><ChevronUp size={12} /></button>
                <button type="button" disabled={idx === dados.linhas.length - 1} onClick={() => onMover(r.id, 1)} title="Descer linha" aria-label="Descer linha"><ChevronDown size={12} /></button>
              </span>
              <MovCampo
                value={dataParaTexto(r.data)}
                disabled={travada}
                onCommit={(t) => { const d = textoParaData(t, mes); if (d !== undefined) onUpdate(r.id, { data: d }); }}
              />
              <select
                className="mov-input"
                value={r.movimento}
                disabled={travada}
                onChange={(e) => onUpdate(r.id, { movimento: e.target.value })}
              >
                {MOV_TIPOS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
              <MovReferencia value={r.referencia} opcoes={opcoes} disabled={travada} onChange={(v) => onUpdate(r.id, { referencia: v })} />
              <MovCampo
                className="dir mov-num"
                value={formatValorMov(r.valor)}
                disabled={travada}
                onCommit={(t) => { const n = parseValorMov(t); if (!Number.isNaN(n)) onUpdate(r.id, { valor: n }); }}
              />
              <span className={"mov-saldo mov-num" + (saldo < 0 ? " neg" : "")}>{currency(saldo)}</span>
              <span className="mov-acoes">
                {real && (
                  <>
                    {r.fechada ? (
                      <button type="button" className="mov-ic ativo" onClick={() => onUpdate(r.id, { fechada: false })} title="Fatura fechada — clique para editar de novo" aria-label="Editar de novo">
                        <Pencil size={13} />
                      </button>
                    ) : (
                      <button type="button" className="mov-ic" onClick={() => onUpdate(r.id, { fechada: true })} title="Fatura fechada (trava a linha)" aria-label="Fatura fechada">
                        <Lock size={13} />
                      </button>
                    )}
                    <button
                      type="button"
                      className={"mov-ic pag" + (r.pago ? " ativo" : "")}
                      onClick={() => onUpdate(r.id, { pago: !r.pago })}
                      title={r.pago ? "Pago — clique para desmarcar" : "Marcar como pago"}
                      aria-label="Pagamento"
                      aria-pressed={r.pago}
                    >
                      <Check size={13} />
                    </button>
                  </>
                )}
                {!travada ? (
                  <button type="button" className="mov-ic mov-x" onClick={() => onDelete(r.id)} title="Remover linha" aria-label="Remover linha">
                    <X size={13} />
                  </button>
                ) : real ? <span className="mov-ic vazio" /> : null}
              </span>
            </div>
          );
        })}
      </div>
      <button type="button" className="mov-add" onClick={onAdd}><Plus size={13} /> Nova linha</button>
    </div>
  );
}

function MovimentacoesPage({ userId, hidden }) {
  const hoje = new Date();
  const mesAtual = monthKey(hoje);
  const [ano, setAno] = useState(hoje.getFullYear());
  const [rows, setRows] = useState([]);
  const [overrides, setOverrides] = useState([]); // { cenario, mes, saldoInicial }
  const [loaded, setLoaded] = useState(false);
  const [erro, setErro] = useState("");
  const [abertos, setAbertos] = useState(() => new Set([mesAtual]));
  const semeados = useRef(new Set());

  useEffect(() => {
    (async () => {
      const [a, b] = await Promise.all([
        supabase.from("movimentacoes").select("*").order("ordem"),
        supabase.from("movimentacoes_meses").select("*"),
      ]);
      if (a.error) {
        setErro(
          a.error.code === "42P01" || /movimentacoes/.test(a.error.message)
            ? "A tabela de movimentações ainda não existe no Supabase. Rode o arquivo schema-movimentacoes.sql no SQL Editor e recarregue a página."
            : a.error.message
        );
        setLoaded(true);
        return;
      }
      setRows(a.data.map(mapMov));
      setOverrides(b.error ? [] : b.data.map((o) => ({ cenario: o.cenario, mes: o.mes, saldoInicial: Number(o.saldo_inicial) || 0 })));
      setLoaded(true);
    })();
  }, []);

  // Importação única da planilha: substitui TODO o Real dos meses dez/2025–dez/2026 (mesmo o que já foi
  // alterado) pelos dados da aba MOV. Roda uma vez por navegador; depois disso o Real é seu.
  useEffect(() => {
    if (!loaded || erro) return;
    const flag = `xcore-mov-import-v2-${userId}`;
    let feito = false;
    try { feito = !!localStorage.getItem(flag); } catch (e) { feito = false; }
    if (feito) return;
    Object.keys(MOV_HISTORICO).forEach((mes) => semeados.current.add(`${mes}|real`));
    (async () => {
      let ok = true;
      for (const [mes, hist] of Object.entries(MOV_HISTORICO)) {
        const del = await supabase.from("movimentacoes").delete().eq("cenario", "real").eq("mes", mes);
        if (del.error) { setErro(del.error.message); ok = false; break; }
        await supabase.from("movimentacoes_meses").delete().eq("cenario", "real").eq("mes", mes);
        const novas = hist.map(([dia, movimento, referencia, valor, pago], i) => ({
          user_id: userId, cenario: "real", mes, ordem: i + 1,
          data: dia ? `${mes}-${String(dia).padStart(2, "0")}` : null,
          movimento, referencia, valor, fechada: false, pago: !!pago,
        }));
        const res = await Promise.all(novas.map((n) => supabase.from("movimentacoes").insert(n).select().single()));
        const falha = res.find((x) => x.error);
        if (falha) { setErro(falha.error.message); ok = false; break; }
        const inseridas = res.map((x) => mapMov(x.data));
        let ovNovo = null;
        if (MOV_SALDOS_INICIAIS[mes] !== undefined) {
          const up = await supabase
            .from("movimentacoes_meses")
            .upsert({ user_id: userId, cenario: "real", mes, saldo_inicial: MOV_SALDOS_INICIAIS[mes] }, { onConflict: "user_id,cenario,mes" });
          if (!up.error) ovNovo = { cenario: "real", mes, saldoInicial: MOV_SALDOS_INICIAIS[mes] };
        }
        setRows((prev) => [...prev.filter((r) => !(r.cenario === "real" && r.mes === mes)), ...inseridas]);
        setOverrides((prev) => [...prev.filter((o) => !(o.cenario === "real" && o.mes === mes)), ...(ovNovo ? [ovNovo] : [])]);
      }
      if (ok) { try { localStorage.setItem(flag, "1"); } catch (e) { /* sem storage: reimporta na próxima vez */ } }
    })();
  }, [loaded, erro, userId]);

  // meses abertos que ainda não têm linhas nascem preenchidos: o Planejado com o modelo padrão e o
  // Real com os dados da planilha (quando existem) ou também com o modelo padrão.
  // Um Real que só tem as linhas padrão zeradas (nada mexido) é trocado pelos dados da planilha.
  useEffect(() => {
    if (!loaded || erro) return;
    abertos.forEach((mes) => {
      for (const cenario of MOV_CENARIOS) {
        const chave = `${mes}|${cenario}`;
        if (semeados.current.has(chave)) continue;
        const atuais = rows.filter((r) => r.cenario === cenario && r.mes === mes);
        const hist = cenario === "real" ? MOV_HISTORICO[mes] : null;
        const intocado = atuais.length > 0 && atuais.every((r) => r.valor === 0 && !r.pago && !r.fechada);
        if (atuais.length > 0 && !(hist && intocado)) continue;
        semeados.current.add(chave);
        const modelo = hist
          ? hist.map(([dia, movimento, referencia, valor, pago]) => ({ dia, movimento, referencia, valor, pago: !!pago }))
          : MOV_PADRAO.map((p) => ({ ...p, valor: 0, pago: false }));
        const novas = modelo.map((p, i) => ({
          user_id: userId, cenario, mes, ordem: i + 1,
          data: p.dia ? `${mes}-${String(p.dia).padStart(2, "0")}` : null,
          movimento: p.movimento, referencia: p.referencia, valor: p.valor, fechada: false, pago: p.pago,
        }));
        const saldoIni = hist && MOV_SALDOS_INICIAIS[mes] !== undefined ? MOV_SALDOS_INICIAIS[mes] : null;
        (async () => {
          // troca as linhas padrão zeradas pelas da planilha (delete + inserts de uma linha só)
          if (atuais.length > 0) {
            const del = await supabase.from("movimentacoes").delete().eq("cenario", cenario).eq("mes", mes);
            if (del.error) { setErro(del.error.message); semeados.current.delete(chave); return; }
            setRows((prev) => prev.filter((r) => !(r.cenario === cenario && r.mes === mes)));
          }
          // um insert por linha (em paralelo), pra nunca juntar várias linhas num comando só
          const res = await Promise.all(novas.map((n) => supabase.from("movimentacoes").insert(n).select().single()));
          const falha = res.find((x) => x.error);
          if (falha) { setErro(falha.error.message); semeados.current.delete(chave); }
          setRows((prev) => [...prev, ...res.filter((x) => !x.error).map((x) => mapMov(x.data))]);
          if (saldoIni !== null) {
            const up = await supabase
              .from("movimentacoes_meses")
              .upsert({ user_id: userId, cenario, mes, saldo_inicial: saldoIni }, { onConflict: "user_id,cenario,mes" });
            if (!up.error) {
              setOverrides((prev) => [...prev.filter((o) => !(o.cenario === cenario && o.mes === mes)), { cenario, mes, saldoInicial: saldoIni }]);
            }
          }
        })();
      }
    });
  }, [loaded, abertos, rows, erro, userId]);

  const opcoesReferencia = useMemo(() => {
    const extras = [...new Set(rows.map((r) => r.referencia.trim()).filter((r) => r && !MOV_REFERENCIAS_BASE.includes(r)))].sort((a, b) => a.localeCompare(b, "pt-BR"));
    return [...MOV_REFERENCIAS_BASE, ...extras];
  }, [rows]);

  // saldo corrido de cada cenário, mês a mês (o fechamento de um mês é a abertura do próximo,
  // a não ser que o saldo inicial daquele mês tenha sido digitado à mão)
  const cadeias = useMemo(() => {
    const meses = rows.map((r) => r.mes);
    const primeiro = [`${ano}-01`, ...meses].sort()[0];
    const ultimo = [`${ano}-12`, ...meses].sort().slice(-1)[0];
    const lista = [];
    for (let m = primeiro; m <= ultimo; m = addFatura(m, 1)) lista.push(m);
    const out = { planejado: new Map(), real: new Map() };
    for (const cenario of MOV_CENARIOS) {
      let anterior = 0;
      for (const mes of lista) {
        const ov = overrides.find((o) => o.cenario === cenario && o.mes === mes);
        const abertura = ov ? ov.saldoInicial : anterior;
        let saldo = abertura;
        const linhas = ordenarMov(rows.filter((r) => r.cenario === cenario && r.mes === mes)).map((r) => {
          saldo = Math.round((saldo + (MOV_SINAL[r.movimento] || 0) * r.valor) * 100) / 100;
          return { r, saldo };
        });
        out[cenario].set(mes, { abertura, fechamento: saldo, linhas, temOverride: !!ov });
        anterior = saldo;
      }
    }
    return out;
  }, [rows, overrides, ano]);

  const atualizar = async (id, patch) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    const { error } = await supabase.from("movimentacoes").update(patch).eq("id", id);
    if (error) setErro(error.message);
  };
  const adicionar = async (cenario, mes) => {
    const ordem = rows.filter((r) => r.cenario === cenario && r.mes === mes).reduce((m, r) => Math.max(m, r.ordem), 0) + 1;
    const { data, error } = await supabase
      .from("movimentacoes")
      .insert({ user_id: userId, cenario, mes, ordem, data: null, movimento: "pagamento", referencia: "", valor: 0, fechada: false, pago: false })
      .select()
      .single();
    if (error) { setErro(error.message); return; }
    setRows((prev) => [...prev, mapMov(data)]);
  };
  const mover = async (cenario, mes, id, dir) => {
    const lista = ordenarMov(rows.filter((r) => r.cenario === cenario && r.mes === mes));
    const i = lista.findIndex((r) => r.id === id);
    const outro = lista[i + dir];
    if (i < 0 || !outro) return;
    const a = lista[i];
    let oa = outro.ordem, ob = a.ordem;
    if (oa === ob) { oa = outro.ordem + dir; } // ordens iguais (raro): desempata
    setRows((prev) => prev.map((r) => (r.id === a.id ? { ...r, ordem: oa } : r.id === outro.id ? { ...r, ordem: ob } : r)));
    const [x, y] = await Promise.all([
      supabase.from("movimentacoes").update({ ordem: oa }).eq("id", a.id),
      supabase.from("movimentacoes").update({ ordem: ob }).eq("id", outro.id),
    ]);
    if (x.error || y.error) setErro((x.error || y.error).message);
  };
  const remover = async (id) => {
    setRows((prev) => prev.filter((r) => r.id !== id));
    const { error } = await supabase.from("movimentacoes").delete().eq("id", id);
    if (error) setErro(error.message);
  };
  const definirSaldoInicial = async (cenario, mes, valor) => {
    if (valor === null) {
      setOverrides((prev) => prev.filter((o) => !(o.cenario === cenario && o.mes === mes)));
      const { error } = await supabase.from("movimentacoes_meses").delete().eq("cenario", cenario).eq("mes", mes);
      if (error) setErro(error.message);
      return;
    }
    setOverrides((prev) => [...prev.filter((o) => !(o.cenario === cenario && o.mes === mes)), { cenario, mes, saldoInicial: valor }]);
    const { error } = await supabase
      .from("movimentacoes_meses")
      .upsert({ user_id: userId, cenario, mes, saldo_inicial: valor }, { onConflict: "user_id,cenario,mes" });
    if (error) setErro(error.message);
  };
  const alternarMes = (mes) =>
    setAbertos((prev) => {
      const n = new Set(prev);
      if (n.has(mes)) n.delete(mes); else n.add(mes);
      return n;
    });

  const meses = Array.from({ length: 12 }, (_, i) => `${ano}-${String(i + 1).padStart(2, "0")}`);

  return (
    <section className={"bank-group mov-pagina" + (hidden ? " mov-hidden" : "")}>
      <div className="group-head">
        <h2>Movimentações</h2>
        <div className="mov-ano">
          <button type="button" className="icon-btn" onClick={() => setAno(ano - 1)} aria-label="Ano anterior"><ChevronLeft size={14} /></button>
          <strong>{ano}</strong>
          <button type="button" className="icon-btn" onClick={() => setAno(ano + 1)} aria-label="Próximo ano"><ChevronRight size={14} /></button>
        </div>
      </div>
      {erro && <p className="mov-erro">{erro}</p>}
      {!loaded && <p className="empty">Carregando…</p>}
      {loaded && !erro && (
        <div className="mov-meses">
          {meses.map((mes) => {
            const aberto = abertos.has(mes);
            const nome = MOV_MESES_NOMES[Number(mes.slice(5, 7)) - 1];
            const plan = cadeias.planejado.get(mes);
            const real = cadeias.real.get(mes);
            return (
              <div key={mes} className={"mov-mes" + (mes === mesAtual ? " atual" : "")}>
                <button type="button" className="mov-mes-head" onClick={() => alternarMes(mes)} aria-expanded={aberto}>
                  {aberto ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                  <span className="mov-mes-nome">{nome} {ano}{mes === mesAtual && <em>atual</em>}</span>
                  <span className="mov-mes-resumo mov-num">
                    {mes >= mesAtual && <>Planejado {plan ? currency(plan.fechamento) : "—"} · </>}Real {real ? currency(real.fechamento) : "—"}
                  </span>
                </button>
                {aberto && plan && real && (
                  <div className={"mov-mes-corpo" + (mes < mesAtual ? " so-real" : "")}>
                    {MOV_CENARIOS.filter((c) => c === "real" || mes >= mesAtual).map((cenario) => (
                      <MovTabela
                        key={cenario}
                        cenario={cenario}
                        mes={mes}
                        dados={cenario === "real" ? real : plan}
                        opcoes={opcoesReferencia}
                        onUpdate={atualizar}
                        onAdd={() => adicionar(cenario, mes)}
                        onDelete={remover}
                        onMover={(id, d) => mover(cenario, mes, id, d)}
                        onSaldoInicial={(v) => definirSaldoInicial(cenario, mes, v)}
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function SortableHead({ sort, setSort, seguro, showBanco, showConferido, todosConferidos, onToggleTodos }) {
  const [revealed, setRevealed] = useState(false);
  const cols = [
    { key: "data", label: "Data" },
    ...(showBanco ? [{ key: "banco", label: "Cartão" }] : []),
    { key: "estabelecimento", label: "Estabelecimento" },
    { key: "categoria", label: "Categoria" },
    { key: "fatura", label: "Fatura" },
  ];
  const click = (key) => setSort((s) => (s.key === key ? { key, dir: -s.dir } : { key, dir: 1 }));
  const arrow = (key) => (sort.key === key ? (sort.dir === 1 ? " ▲" : " ▼") : "");
  const clickParcelamento = () => setSort((s) => {
    if (s.key === "parcelaAtual" && s.dir === 1) return { key: "parcelaAtual", dir: -1 };
    if (s.key === "parcelaAtual" && s.dir === -1) return { key: "parcelaTotal", dir: 1 };
    if (s.key === "parcelaTotal" && s.dir === 1) return { key: "parcelaTotal", dir: -1 };
    return { key: "parcelaAtual", dir: 1 };
  });
  const parcelamentoArrow = (sort.key === "parcelaAtual" || sort.key === "parcelaTotal") ? (sort.dir === 1 ? " ▲" : " ▼") : "";
  const parcelamentoTitle = sort.key === "parcelaTotal" ? "Ordenando por quantidade de parcelas" : "Ordenando por número da parcela atual";
  return (
    <div className={"tx-row tx-row-head" + (showBanco ? " tx-row-banco" : "") + (showConferido ? " tx-row-conferido" : "")}>
      {cols.map((c) => (
        <button key={c.key} className={"tx-head-btn" + (c.key === "estabelecimento" ? " tx-head-btn-left" : "")} onClick={() => click(c.key)}>
          <MaskText value={c.label} active={seguro} show={revealed} />{arrow(c.key)}
        </button>
      ))}
      <button className="tx-head-btn" onClick={clickParcelamento} title={parcelamentoTitle}>
        <MaskText value="Parcelamento" active={seguro} show={revealed} />{parcelamentoArrow}
      </button>
      <button className="tx-head-btn" onClick={() => click("total")}><MaskText value="Valor Total" active={seguro} show={revealed} />{arrow("total")}</button>
      <button className="tx-head-btn" onClick={() => click("mes")}><MaskText value="Valor/Mês" active={seguro} show={revealed} />{arrow("mes")}</button>
      {seguro ? <RevealButton onHoldChange={setRevealed} small /> : <span />}
      <span /><span />
      {showConferido && (
        <input
          type="checkbox"
          className="conferido-check"
          checked={!!todosConferidos}
          onChange={(e) => onToggleTodos(e.target.checked)}
          title="Marcar/desmarcar todos como conferidos"
        />
      )}
    </div>
  );
}

function MultiFilter({ label, options, selected, onChange, seguro }) {
  const [open, setOpen] = useState(false);
  if (options.length === 0) return null;
  const toggle = (value) => {
    onChange(selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value]);
  };
  return (
    <div className="multi-filter">
      <button type="button" className="filter-select" onClick={() => setOpen((o) => !o)}>
        <Mask value={label} active={seguro} />{selected.length > 0 ? ` (${selected.length})` : ""}
      </button>
      {open && (
        <div className="multi-filter-panel">
          <div className="multi-filter-actions">
            {selected.length > 0 && <button type="button" className="ignore-link" onClick={() => onChange([])}>Limpar</button>}
            <button type="button" className="ignore-link" onClick={() => setOpen(false)}>Fechar</button>
          </div>
          {options.map((o) => (
            <label key={o.value} className="multi-filter-option">
              <input type="checkbox" checked={selected.includes(o.value)} onChange={() => toggle(o.value)} />
              <Mask value={o.label} active={seguro} />
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

function GeralView({ transactions, categories, merchants, patterns, fechamentosFatura, hidden, seguro, search, filtros, setFiltros, sort, setSort, onApprove, onIgnore, onRevert, onRemove }) {
  const todasCredito = transactions.filter((t) => t.tipo === "Crédito" && t.status !== "excluida");
  const all = todasCredito.filter((t) => t.status === "categorizado");
  const pending = todasCredito.filter((t) => t.status !== "categorizado");
  const nomeDe = (t) => merchants.find((m) => m.id === t.merchantId)?.name || t.estabelecimento;

  const opcoes = {
    bancos: [...new Set(all.map((t) => t.banco))].sort(),
    estabs: [...new Set(all.map(nomeDe))].sort(),
    categorias: [...new Set(all.map((t) => t.categoryId))]
      .map((id) => categories.find((c) => c.id === id))
      .filter(Boolean)
      .sort((a, b) => a.name.localeCompare(b.name)),
    datas: [...new Set(all.map((t) => t.data))].sort(),
    faturas: [...new Set(all.map((t) => competencia(t, fechamentosFatura)))].sort(),
  };

  const q = search || "";
  const pendingF = dedupPendentes(pending.filter((t) => matchesSearch(t, categories, merchants, q, fechamentosFatura)), merchants, patterns).sort((a, b) => b.data.localeCompare(a.data));

  const filtrados = all.filter((t) => {
    if (!matchesSearch(t, categories, merchants, q, fechamentosFatura)) return false;
    if (filtros.bancos.length && !filtros.bancos.includes(t.banco)) return false;
    if (filtros.categorias.length && !filtros.categorias.includes(t.categoryId)) return false;
    if (filtros.datas.length && !filtros.datas.includes(t.data)) return false;
    if (filtros.faturas.length && !filtros.faturas.includes(competencia(t, fechamentosFatura))) return false;
    if (filtros.estabs.length && !filtros.estabs.includes(nomeDe(t))) return false;
    return true;
  });

  const sortValue = (t, key) => {
    switch (key) {
      case "data": return t.data;
      case "estabelecimento": return nomeDe(t).toLowerCase();
      case "categoria": return (categories.find((c) => c.id === t.categoryId)?.name || "").toLowerCase();
      case "fatura": return competencia(t, fechamentosFatura);
      case "parcelaTotal": return t.parcelaTotal;
      case "parcelaAtual": return t.parcelaAtual;
      case "total": return t.valor * t.parcelaTotal;
      case "mes": return t.valor;
      default: return t.data;
    }
  };
  const ordenados = [...filtrados].sort((a, b) => {
    const va = sortValue(a, sort.key), vb = sortValue(b, sort.key);
    if (va < vb) return -1 * sort.dir;
    if (va > vb) return 1 * sort.dir;
    return 0;
  });

  const total = filtrados.reduce((s, t) => s + Number(t.valor), 0);

  return (
    <section className="bank-group">
      <div className="group-head">
        <h2><Mask value="Gastos gerais no cartão de crédito" active={seguro} /></h2>
        <span className="group-total"><Mask value={currency(total)} active={hidden} mono /> <span className="of">· {filtrados.length} lançamento(s)</span></span>
      </div>

      <div className="filter-row" style={{ marginBottom: 14 }}>
        <MultiFilter label="Cartão" options={opcoes.bancos.map((b) => ({ value: b, label: displayBanco(b) }))} selected={filtros.bancos} onChange={(v) => setFiltros({ ...filtros, bancos: v })} seguro={seguro} />
        <MultiFilter label="Datas" options={opcoes.datas.map((d) => ({ value: d, label: `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` }))} selected={filtros.datas} onChange={(v) => setFiltros({ ...filtros, datas: v })} seguro={seguro} />
        <MultiFilter label="Estabelecimentos" options={opcoes.estabs.map((e) => ({ value: e, label: e }))} selected={filtros.estabs} onChange={(v) => setFiltros({ ...filtros, estabs: v })} seguro={seguro} />
        <MultiFilter label="Categorias" options={opcoes.categorias.map((c) => ({ value: c.id, label: c.name }))} selected={filtros.categorias} onChange={(v) => setFiltros({ ...filtros, categorias: v })} seguro={seguro} />
        <MultiFilter label="Faturas" options={opcoes.faturas.map((f) => ({ value: f, label: f }))} selected={filtros.faturas} onChange={(v) => setFiltros({ ...filtros, faturas: v })} seguro={seguro} />
      </div>

      {pendingF.length > 0 && (
        <>
          <p className="tx-subhead"><Mask value="Pendentes de aprovação" active={seguro} /></p>
          <div className="pendentes-cards">
            {pendingF.map((t) => (
              <ApprovalRow key={t.id} tx={t} categories={categories} merchants={merchants} patterns={patterns} fechamentosFatura={fechamentosFatura} allTransactions={all} hidden={hidden} seguro={seguro} onApprove={onApprove} onIgnore={onIgnore} />
            ))}
          </div>
        </>
      )}

      {ordenados.length === 0 ? (
        pendingF.length === 0 && <p className="empty">Nada encontrado.</p>
      ) : (
        <div className="tx-list">
          <SortableHead sort={sort} setSort={setSort} seguro={seguro} showBanco />
          {ordenados.map((t) => (
            <DisplayRow key={t.id} tx={t} categories={categories} merchants={merchants} patterns={patterns} fechamentosFatura={fechamentosFatura} hidden={hidden} seguro={seguro} showYear showBanco onApprove={onApprove} onRevert={onRevert} onRemove={onRemove} />
          ))}
        </div>
      )}
    </section>
  );
}

function BankGroupSection({ banco, tipo, transactions, allTransactionsGlobal, categories, merchants, patterns, fechamentosFatura, search, hidden, seguro, onApprove, onIgnore, onRevert, onRemove, onToggleConferido, onToggleConferidoEmLote }) {
  const [sortNovas, setSortNovas] = useState(() => loadLS(`sortNovas_${banco}_${tipo}`, { key: "data", dir: -1 }));
  const [sortProgramadas, setSortProgramadas] = useState(() => loadLS(`sortProgramadas_${banco}_${tipo}`, { key: "data", dir: -1 }));
  const [abertoNovas, setAbertoNovas] = useState(false);
  const [abertoProgramadas, setAbertoProgramadas] = useState(false);
  useEffect(() => { saveLS(`sortNovas_${banco}_${tipo}`, sortNovas); }, [sortNovas, banco, tipo]);
  useEffect(() => { saveLS(`sortProgramadas_${banco}_${tipo}`, sortProgramadas); }, [sortProgramadas, banco, tipo]);
  const all = transactions.filter((t) => t.banco === banco && t.tipo === tipo);
  if (all.length === 0) return null;

  const approved = all.filter((t) => t.status === "categorizado");
  const approvedGlobal = (allTransactionsGlobal || transactions).filter(
    (t) => t.banco === banco && t.tipo === tipo && t.status === "categorizado"
  );
  // Parcela 1 é sempre nova transação (acabou de acontecer). "Programada" é só a partir
  // da parcela 2 — não importa mais comparar mês da compra com mês da fatura, isso causava
  // classificação errada sempre que a fatura calculada difere do mês da compra (comum em
  // faturas de cartão por natureza, e também em importações onde a fatura é definida na mão).
  const isProgramada = (t) => t.parcelaAtual > 1;
  const programadas = approved.filter(isProgramada);
  const novas = approved.filter((t) => !isProgramada(t));
  const pending = all.filter((t) => t.status !== "categorizado");

  const nomeDe = (t) => merchants.find((m) => m.id === t.merchantId)?.name || t.estabelecimento;

  const sortValue = (t, key) => {
    switch (key) {
      case "data": return t.data;
      case "estabelecimento": return nomeDe(t).toLowerCase();
      case "categoria": return (categories.find((c) => c.id === t.categoryId)?.name || "").toLowerCase();
      case "fatura": return competencia(t, fechamentosFatura);
      case "parcelaTotal": return t.parcelaTotal;
      case "parcelaAtual": return t.parcelaAtual;
      case "total": return t.valor * t.parcelaTotal;
      case "mes": return t.valor;
      default: return t.data;
    }
  };
  const aplicarOrdenacao = (list, sort) =>
    [...list].sort((a, b) => {
      const va = sortValue(a, sort.key), vb = sortValue(b, sort.key);
      if (va < vb) return -1 * sort.dir;
      if (va > vb) return 1 * sort.dir;
      return 0;
    });

  const q = search || "";
  const pendingF = dedupPendentes(pending.filter((t) => matchesSearch(t, categories, merchants, q, fechamentosFatura)), merchants, patterns).sort((a, b) => b.data.localeCompare(a.data));
  const novasF = aplicarOrdenacao(novas.filter((t) => matchesSearch(t, categories, merchants, q, fechamentosFatura)), sortNovas);
  const programadasF = aplicarOrdenacao(programadas.filter((t) => matchesSearch(t, categories, merchants, q, fechamentosFatura)), sortProgramadas);

  // os totais do resumo ficam fixos (mês inteiro), não mudam com a busca
  const totalNovas = novas.reduce((s, t) => s + Number(t.valor), 0);
  const totalProgramadas = programadas.reduce((s, t) => s + Number(t.valor), 0);
  const totalFatura = totalNovas + totalProgramadas;
  const pix = approved.filter((t) => t.pixCredito);
  const totalPix = pix.reduce((s, t) => s + Number(t.valor), 0);

  return (
    <section className="bank-group">
      <div className="group-head">
        <h2><Mask value={`${displayBanco(banco)} · ${tipo}`} active={seguro} /></h2>
        {pending.length > 0 && <span className="group-total of">{pending.length} pendente(s)</span>}
      </div>

      <div className="fatura-summary">
        <span>{seguro ? <Mask value={`Total da fatura ${currency(totalFatura)} (${approved.length})`} active mono /> : <>Total da fatura <strong><Mask value={currency(totalFatura)} active={hidden} mono /></strong> ({approved.length})</>}</span>
        <span>{seguro ? <Mask value={`Novas transações ${currency(totalNovas)} (${novas.length})`} active mono /> : <>Novas transações <strong><Mask value={currency(totalNovas)} active={hidden} mono /></strong> ({novas.length})</>}</span>
        <span>{seguro ? <Mask value={`Parcelas programadas ${currency(totalProgramadas)} (${programadas.length})`} active mono /> : <>Parcelas programadas <strong><Mask value={currency(totalProgramadas)} active={hidden} mono /></strong> ({programadas.length})</>}</span>
        {pix.length > 0 && (
          <span>{seguro ? <Mask value={`Pix no Crédito ${currency(totalPix)} (${pix.length})`} active mono /> : <>Pix no Crédito <strong><Mask value={currency(totalPix)} active={hidden} mono /></strong> ({pix.length})</>}</span>
        )}
      </div>

      {pendingF.length > 0 && (
        <>
          <p className="tx-subhead"><Mask value="Pendentes de aprovação" active={seguro} /></p>
          <div className="pendentes-cards">
            {pendingF.map((t) => (
              <ApprovalRow key={t.id} tx={t} categories={categories} merchants={merchants} patterns={patterns} fechamentosFatura={fechamentosFatura} allTransactions={approvedGlobal} hidden={hidden} seguro={seguro} onApprove={onApprove} onIgnore={onIgnore} />
            ))}
          </div>
        </>
      )}

      {novasF.length > 0 && (
        <>
          <div className="tx-subhead-row">
            <button className="tx-collapse-btn" onClick={() => setAbertoNovas((v) => !v)}>
              {abertoNovas ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              <span className="tx-subhead"><Mask value="Novas transações" active={seguro} /></span>
              <span className="tx-collapse-count">({novasF.length})</span>
            </button>
          </div>
          {abertoNovas && (
            <div className="tx-list">
              <SortableHead
                sort={sortNovas} setSort={setSortNovas} seguro={seguro} showConferido
                todosConferidos={novasF.length > 0 && novasF.every((t) => t.conferido)}
                onToggleTodos={(v) => onToggleConferidoEmLote(novasF.map((t) => t.id), v)}
              />
              {novasF.map((t) => (
                <DisplayRow key={t.id} tx={t} categories={categories} merchants={merchants} patterns={patterns} fechamentosFatura={fechamentosFatura} hidden={hidden} seguro={seguro} showConferido onToggleConferido={onToggleConferido} onApprove={onApprove} onRevert={onRevert} onRemove={onRemove} />
              ))}
            </div>
          )}
        </>
      )}

      {programadasF.length > 0 && (
        <>
          <div className="tx-subhead-row">
            <button className="tx-collapse-btn" onClick={() => setAbertoProgramadas((v) => !v)}>
              {abertoProgramadas ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              <span className="tx-subhead"><Mask value="Parcelas programadas" active={seguro} /></span>
              <span className="tx-collapse-count">({programadasF.length})</span>
            </button>
          </div>
          {abertoProgramadas && (
            <div className="tx-list">
              <SortableHead
                sort={sortProgramadas} setSort={setSortProgramadas} seguro={seguro} showConferido
                todosConferidos={programadasF.length > 0 && programadasF.every((t) => t.conferido)}
                onToggleTodos={(v) => onToggleConferidoEmLote(programadasF.map((t) => t.id), v)}
              />
              {programadasF.map((t) => (
                <DisplayRow key={t.id} tx={t} categories={categories} merchants={merchants} patterns={patterns} fechamentosFatura={fechamentosFatura} hidden={hidden} seguro={seguro} showConferido onToggleConferido={onToggleConferido} onApprove={onApprove} onRevert={onRevert} onRemove={onRemove} />
              ))}
            </div>
          )}
        </>
      )}

      {pendingF.length === 0 && novasF.length === 0 && programadasF.length === 0 && (
        <p className="empty">Nada encontrado.</p>
      )}
    </section>
  );
}

function DisplayRow({ tx, categories, merchants, patterns, fechamentosFatura, hidden, seguro, showYear, showBanco, showConferido, onToggleConferido, onApprove, onRevert, onRemove }) {
  const [editing, setEditing] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [confirmandoExcluir, setConfirmandoExcluir] = useState(false);
  const [escopoExcluir, setEscopoExcluir] = useState("so_esta");
  const merch = merchants.find((m) => m.id === tx.merchantId);
  const cat = categories.find((c) => c.id === tx.categoryId);
  const nomeExibido = merch?.name || tx.estabelecimento;
  const nomeOriginalDiferente = merch && merch.name !== tx.estabelecimento ? tx.estabelecimento : null;
  const ehPix = !!tx.pixCredito;
  const parcelada = tx.status === "categorizado" && tx.parcelaTotal > 1;

  const clicarExcluir = () => {
    if (parcelada) setConfirmandoExcluir(true);
    else onRemove(tx.id);
  };

  if (editing) {
    return (
      <ApprovalRow
        tx={tx}
        categories={categories}
        merchants={merchants}
        patterns={patterns}
        fechamentosFatura={fechamentosFatura}
        hidden={hidden}
        seguro={seguro}
        mode="editing"
        onApprove={(t, payload) => { onApprove(t, payload); setEditing(false); }}
        onCancel={() => setEditing(false)}
        onRevert={(id) => { onRevert(id); setEditing(false); }}
      />
    );
  }

  return (
    <div className={"tx-row" + (showBanco ? " tx-row-banco" : "") + (showConferido ? " tx-row-conferido" : "")} data-tx-id={tx.id} style={{ position: confirmandoExcluir ? "relative" : undefined }}>
      <span className="tx-cell" title={`${tx.data.slice(8, 10)}/${tx.data.slice(5, 7)}/${tx.data.slice(0, 4)}`}>{tx.data.slice(8, 10)}/{tx.data.slice(5, 7)}/{tx.data.slice(2, 4)}</span>
      {showBanco && <span className="tx-cell" title={displayBanco(tx.banco)}><Mask value={displayBanco(tx.banco)} active={seguro} /></span>}
      <span className="tx-cell tx-cell-estab" title={seguro ? "" : `${nomeExibido}${nomeOriginalDiferente ? ` (${nomeOriginalDiferente})` : ""}`}>
        <span className="tx-estab-nome">
          <MaskText value={nomeExibido} active={seguro} show={revealed} />
        </span>
        {ehPix && <span className="pix-badge" title="Pix no Crédito">Pix no Crédito</span>}
      </span>
      <span className="tx-cell" title={seguro ? "" : (cat?.name || "")}><MaskText value={cat?.name || "—"} active={seguro} show={revealed} /></span>
      <span className="tx-cell" title={competencia(tx, fechamentosFatura)}>{competencia(tx, fechamentosFatura)}</span>
      <span className="tx-cell" title={`Parcela ${tx.parcelaAtual} de ${tx.parcelaTotal}`}>{tx.parcelaAtual}/{tx.parcelaTotal}</span>
      <span className="tx-cell tx-cell-mono" title={hidden || seguro ? "" : currency(tx.valor * tx.parcelaTotal)}><MaskText value={currency(tx.valor * tx.parcelaTotal)} active={hidden} show={revealed} mono /></span>
      <span className="tx-cell tx-cell-mono" title={hidden || seguro ? "" : currency(tx.valor)}><MaskText value={currency(tx.valor)} active={hidden} show={revealed} mono /></span>
      {(hidden || seguro) ? <RevealButton onHoldChange={setRevealed} small /> : <span />}
      <button className="ledger-remove" onClick={() => setEditing(true)} aria-label="Editar" title="Editar sem voltar pra pendentes"><Pencil size={14} /></button>
      <button className="ledger-remove" onClick={clicarExcluir} aria-label="Excluir" title="Excluir permanentemente"><X size={14} /></button>
      {showConferido && (
        <input
          type="checkbox"
          className="conferido-check"
          checked={!!tx.conferido}
          onChange={(e) => onToggleConferido(tx.id, e.target.checked)}
          title="Já conferi com a fatura original"
        />
      )}
      {confirmandoExcluir && (
        <div className="excluir-popup">
          <p>Excluir qual parcela?</p>
          <label><input type="radio" name={`excl-${tx.id}`} checked={escopoExcluir === "so_esta"} onChange={() => setEscopoExcluir("so_esta")} /> Só esta parcela</label>
          <label><input type="radio" name={`excl-${tx.id}`} checked={escopoExcluir === "seguintes"} onChange={() => setEscopoExcluir("seguintes")} /> Esta e as seguintes</label>
          <label><input type="radio" name={`excl-${tx.id}`} checked={escopoExcluir === "todas"} onChange={() => setEscopoExcluir("todas")} /> Todas as parcelas</label>
          <div className="excluir-popup-actions">
            <button className="submit-btn" style={{ padding: "5px 12px" }} onClick={() => { onRemove(tx.id, escopoExcluir); setConfirmandoExcluir(false); }}>Excluir</button>
            <button className="ledger-remove" onClick={() => setConfirmandoExcluir(false)}>Cancelar</button>
          </div>
        </div>
      )}
    </div>
  );
}

function EstabelecimentoInput({ value, onChange, merchants }) {
  const [foco, setFoco] = useState(false);
  const termo = value.trim().toLowerCase();
  const sugestoes = termo.length > 0
    ? merchants.filter((m) => m.name.toLowerCase().includes(termo)).slice(0, 6)
    : [];
  return (
    <div className="estab-autocomplete">
      <input
        className="tx-input"
        placeholder="Estabelecimento"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => setFoco(true)}
        onBlur={() => setTimeout(() => setFoco(false), 150)}
        autoComplete="off"
      />
      {foco && sugestoes.length > 0 && (
        <div className="estab-suggestions">
          {sugestoes.map((m) => (
            <button
              key={m.id}
              type="button"
              className="estab-suggestion"
              onMouseDown={(e) => { e.preventDefault(); onChange(m.name); setFoco(false); }}
            >
              {m.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ApprovalRow({ tx, categories, merchants, patterns, fechamentosFatura, allTransactions = [], hidden, seguro, onApprove, onIgnore, mode = "pending", onCancel, onRevert }) {
  const [merchantName, setMerchantName] = useState("");
  const [pixCredito, setPixCredito] = useState(false);
  const [categoryId, setCategoryId] = useState(categories[0]?.id);
  const [banco, setBanco] = useState(tx.banco);
  const [fatura, setFatura] = useState(competencia(tx, fechamentosFatura));
  const [data, setData] = useState(tx.data);
  const parcelaDetectada = parseParcela(tx.estabelecimento);
  const [parcelaAtual, setParcelaAtual] = useState(tx.parcelaAtual > 1 ? tx.parcelaAtual : parcelaDetectada.atual);
  const [parcelaTotal, setParcelaTotal] = useState(tx.parcelaTotal > 1 ? tx.parcelaTotal : parcelaDetectada.total);
  const [valorMes, setValorMes] = useState(String(tx.valor).replace(".", ","));
  const [escopo, setEscopo] = useState("so_esta");
  const faturaAutomatica = competencia(tx, fechamentosFatura);
  const valorMesNum = parseFloat(valorMes.replace(",", ".")) || 0;

  const possiveisDuplicatas = allTransactions.filter((t) => {
    if (t.id === tx.id || !t.merchantId) return false;
    if (t.banco !== banco) return false;
    if (competencia(t, fechamentosFatura) !== fatura) return false;
    const m = merchants.find((mm) => mm.id === t.merchantId);
    if (!m || m.name.trim().toLowerCase() !== merchantName.trim().toLowerCase()) return false;
    if (t.categoryId !== categoryId) return false;
    if (!!t.pixCredito !== pixCredito) return false;
    return Math.abs(t.valor - valorMesNum) <= 0.5;
  });

  useEffect(() => {
    const isBradesco = tx.banco === "Bradesco";
    const isPixRaw = !isBradesco && /^pix no cr[éÃ]©?dito\s*-/i.test(tx.estabelecimento.trim());

    if (tx.merchantId) {
      const m = merchants.find((mm) => mm.id === tx.merchantId);
      if (m) {
        setMerchantName(m.name);
        setCategoryId(tx.categoryId || m.categoryId || categories[0]?.id);
        setPixCredito(!!tx.pixCredito); // já aprovada — usa o valor real gravado nela
        return;
      }
    }
    const patMatch = matchPattern(patterns, tx.estabelecimento);
    if (patMatch) {
      const m = merchants.find((mm) => mm.id === patMatch.merchantId);
      if (m) {
        setMerchantName(m.name);
        if (m.categoryId) setCategoryId(m.categoryId);
        // pendente nova: Pix é por transação, não por estabelecimento — não herda do histórico
        setPixCredito(isPixRaw);
        return;
      }
    }
    const alvo = tx.estabelecimento.toLowerCase();
    const guess = merchants.find((m) => alvo.includes(m.name.toLowerCase()));
    if (guess) {
      setMerchantName(guess.name);
      if (guess.categoryId) setCategoryId(guess.categoryId);
      setPixCredito(isPixRaw);
    } else {
      const cleaned = stripParcela(tx.estabelecimento).replace(/^pix no cr[éÃ]©?dito\s*-\s*/i, "").trim();
      const looksPerson = !isBradesco && looksLikePersonName(cleaned);
      setPixCredito(isPixRaw || looksPerson);
      setMerchantName(titleCase(cleaned));
      const dica = ESTABELECIMENTOS_CONHECIDOS.find((d) => d.match.test(tx.estabelecimento));
      if (dica) {
        const cat = categories.find((c) => c.name === dica.categoryName);
        if (cat) setCategoryId(cat.id);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleMerchantChange = (value) => {
    setMerchantName(value);
    const match = merchants.find((m) => m.name.toLowerCase() === value.trim().toLowerCase());
    if (match?.categoryId) setCategoryId(match.categoryId);
  };

  const submit = () => {
    onApprove(tx, {
      merchantName: merchantName.trim(), categoryId,
      competenciaOverride: (escopo === "todas" || fatura !== faturaAutomatica) ? fatura : null,
      parcelaAtual, parcelaTotal, valor: valorMesNum, data, pixCredito, banco, escopo,
    });
  };

  return (
    <div className={mode === "editing" ? "approval-card approval-card-editing" : "approval-card"}>
      {possiveisDuplicatas.length > 0 && (
        <div className="duplicate-warning">
          <div className="duplicate-warning-head">
            <AlertTriangle size={13} color="var(--warn)" />
            <span>Parecido com {possiveisDuplicatas.length} lançamento{possiveisDuplicatas.length > 1 ? "s" : ""} já aprovado{possiveisDuplicatas.length > 1 ? "s" : ""} nesta mesma fatura:</span>
            <button className="ignore-link" onClick={() => onIgnore(tx.id)}>Excluir transação pendente</button>
          </div>
          <div className="duplicate-warning-list">
            {possiveisDuplicatas.map((d) => {
              const dMerch = merchants.find((m) => m.id === d.merchantId);
              const dCat = categories.find((c) => c.id === d.categoryId);
              return (
                <div key={d.id} className="duplicate-warning-item">
                  <span className="tx-date">{d.data.slice(8, 10)}/{d.data.slice(5, 7)}</span>
                  <span><Mask value={displayBanco(d.banco)} active={seguro} /></span>
                  <span><Mask value={dMerch?.name || d.estabelecimento} active={seguro} /></span>
                  <span><Mask value={dCat?.name || "—"} active={seguro} /></span>
                  <span>{competencia(d, fechamentosFatura)}</span>
                  <span>parc. {d.parcelaAtual}/{d.parcelaTotal}</span>
                  <span className="tx-valor-total"><Mask value={currency(d.valor * d.parcelaTotal)} active={hidden} mono /></span>
                  <span className="tx-valor-total"><Mask value={currency(d.valor)} active={hidden} mono /></span>
                </div>
              );
            })}
          </div>
        </div>
      )}
      <div className="approval-top">
        <div className="approval-field">
          <label>Data</label>
          <input className="tx-input" type="date" value={data} onChange={(e) => setData(e.target.value)} />
        </div>
        <div className="approval-field approval-field-grow">
          <label>Estabelecimento</label>
          <EstabelecimentoInput value={merchantName} onChange={handleMerchantChange} merchants={merchants} />
          <span className="tx-raw-hint" title={seguro ? "" : tx.estabelecimento}><Mask value={tx.estabelecimento} active={seguro} /></span>
          {tx.paymentData && (
            <span className="tx-raw-hint" style={{ color: "var(--gold)" }} title={JSON.stringify(tx.paymentData)}>
              paymentData: {JSON.stringify(tx.paymentData)}
            </span>
          )}
          {banco !== "Bradesco" && (
            <label className="checkbox" style={{ marginTop: 3 }}>
              <input type="checkbox" checked={pixCredito} onChange={(e) => setPixCredito(e.target.checked)} />
              Pix no Crédito
            </label>
          )}
        </div>
        <div className="approval-field">
          <label>Categoria</label>
          <select className="tx-input" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      </div>
      <div className="approval-bottom">
        <div className="approval-field">
          <label>Cartão</label>
          <span className="tx-valor-total">{displayBanco(banco)}</span>
        </div>
        <div className="approval-field">
          <label>Fatura</label>
          <input className="tx-input" type="month" value={fatura} onChange={(e) => setFatura(e.target.value)} title="Fatura em que essa transação será lançada" />
        </div>
        <div className="approval-field approval-field-parcela">
          <label>Parcela</label>
          <span className="tx-parcela-edit">
            <input className="tx-parcela-input" type="number" min="1" value={parcelaAtual} onFocus={(e) => e.target.select()} onChange={(e) => setParcelaAtual(parseInt(e.target.value) || 1)} />
            <span>/</span>
            <input className="tx-parcela-input" type="number" min="1" value={parcelaTotal} onFocus={(e) => e.target.select()} onChange={(e) => setParcelaTotal(parseInt(e.target.value) || 1)} />
          </span>
        </div>
        <div className="approval-field">
          <label>Valor / mês</label>
          <span className="tx-valor-total"><Mask value={currency(valorMesNum)} active={hidden} mono /></span>
        </div>
        <div className="approval-field">
          <label>Valor Total</label>
          <span className="tx-valor-total"><Mask value={currency(valorMesNum * parcelaTotal)} active={hidden} mono /></span>
        </div>
        {mode === "editing" && parcelaTotal > 1 && (
          <div className="approval-field approval-field-grow">
            <label>Aplicar a</label>
            <div className="escopo-radios">
              <label><input type="radio" name={`escopo-${tx.id}`} checked={escopo === "so_esta"} onChange={() => setEscopo("so_esta")} /> Só esta parcela</label>
              <label><input type="radio" name={`escopo-${tx.id}`} checked={escopo === "seguintes"} onChange={() => setEscopo("seguintes")} /> Esta e as seguintes</label>
              <label><input type="radio" name={`escopo-${tx.id}`} checked={escopo === "todas"} onChange={() => setEscopo("todas")} /> Todas as parcelas</label>
            </div>
          </div>
        )}
        <div className="approval-actions">
          <button className="confirm-btn" disabled={!merchantName.trim()} onClick={submit}>
            <Check size={14} />
          </button>
          {mode === "editing" ? (
            <>
              <button className="ledger-remove" onClick={() => onRevert(tx.id)} aria-label="Voltar para pendentes" title="Voltar para pendentes"><RotateCcw size={14} /></button>
              <button className="ledger-remove" onClick={onCancel} aria-label="Cancelar edição" title="Cancelar"><X size={14} /></button>
            </>
          ) : (
            <button className="ledger-remove" onClick={() => onIgnore(tx.id)} aria-label="Excluir" title="Excluir permanentemente"><X size={14} /></button>
          )}
        </div>
      </div>
    </div>
  );
}

let pdfjsCarregando = null;
function carregarPdfJs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  if (pdfjsCarregando) return pdfjsCarregando;
  pdfjsCarregando = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
    script.onload = () => {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
      resolve(window.pdfjsLib);
    };
    script.onerror = () => reject(new Error("Não consegui carregar a biblioteca de leitura de PDF."));
    document.head.appendChild(script);
  });
  return pdfjsCarregando;
}

let papaCarregando = null;
function carregarPapaParse() {
  if (window.Papa) return Promise.resolve(window.Papa);
  if (papaCarregando) return papaCarregando;
  papaCarregando = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdnjs.cloudflare.com/ajax/libs/PapaParse/5.4.1/papaparse.min.js";
    script.onload = () => resolve(window.Papa);
    script.onerror = () => reject(new Error("Não consegui carregar a biblioteca de leitura de CSV."));
    document.head.appendChild(script);
  });
  return papaCarregando;
}

function ImportModal({ categories, bancos, tipos, userId, onClose, onImported, setError }) {
  const [modo, setModo] = useState("pendente"); // "pendente" | "categorizado"
  const [linhas, setLinhas] = useState(null); // null = nada carregado ainda
  const [nomeArquivo, setNomeArquivo] = useState("");
  const [erroLeitura, setErroLeitura] = useState("");
  const [importando, setImportando] = useState(false);
  const [fechamentosParaCriar, setFechamentosParaCriar] = useState(null);
  const [diagnostico, setDiagnostico] = useState(null);

  const norm = (s) => (s || "").toString().trim().toLowerCase();

  const acharCampo = (row, ...nomes) => {
    for (const key of Object.keys(row)) {
      if (nomes.includes(norm(key))) return row[key];
    }
    return "";
  };

  const parseParcelamentoCampo = (v) => {
    const s = (v || "").toString().trim();
    const m = s.match(/(\d+)\s*\/\s*(\d+)/);
    if (m) return { atual: parseInt(m[1], 10), total: parseInt(m[2], 10) };
    const n = parseInt(s, 10);
    if (n > 1) return { atual: 1, total: n };
    return { atual: 1, total: 1 };
  };

  const parseValorCampo = (v) => {
    if (typeof v === "number") return v;
    const s = (v || "").toString().replace(/[R$\s]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
    return parseFloat(s) || 0;
  };

  const parseDataCampo = (v) => {
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    const s = (v || "").toString().trim();
    const br = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})$/);
    if (br) {
      const [, d, m, y] = br;
      const ano = y.length === 2 ? `20${y}` : y;
      return `${ano}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
    }
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    return "";
  };

  const acharBanco = (v) => {
    const s = norm(v);
    return bancos.find((b) => norm(displayBanco(b)) === s || norm(b) === s) || null;
  };

  const acharCategoria = (v) => {
    const s = norm(v);
    return categories.find((c) => norm(c.name) === s) || null;
  };

  const montarLinha = (i, { data, estabelecimento, banco, parcelaAtual, parcelaTotal, valorMes, categoriaRaw, competenciaOverride }) => {
    const cat = categoriaRaw ? acharCategoria(categoriaRaw) : null;
    const erros = [];
    if (!data) erros.push("data inválida");
    if (!estabelecimento) erros.push("sem estabelecimento");
    if (modo === "categorizado" && !cat) erros.push(`categoria "${categoriaRaw || ""}" não encontrada`);
    if (!banco) erros.push(`cartão não encontrado`);
    if (!valorMes) erros.push("valor inválido");
    return { linha: i, data, estabelecimento, categoryId: cat?.id, categoriaNome: cat?.name, banco, parcelaAtual, parcelaTotal, valorMes, competenciaOverride, erros };
  };

  // Fatura da Nubank exportada em CSV (colunas: date, title, amount).
  // "Pagamento recebido" não é transação (é a quitação da fatura); "Crédito de "X"" é estorno
  // (o valor já vem negativo); "X - Parcela N/M" tem o parcelamento embutido no texto.
  const parseNubankCSV = async (file) => {
    const Papa = await carregarPapaParse();
    const text = await file.text();
    const { data: registros } = Papa.parse(text.trim(), { header: true, skipEmptyLines: true });

    // a Nubank nomeia o arquivo exportado com a data de download, que cai dentro do mês da
    // própria fatura (ex: "Nubank_2026-02-08.csv" = fatura de fevereiro/2026) — usa isso como
    // a competência de todas as linhas, igual fazemos com o "Vencimento" do PDF do Bradesco
    const nomeMatch = file.name.match(/(\d{4})-(\d{2})-\d{2}/);
    let competenciaAtual = nomeMatch ? `${nomeMatch[1]}-${nomeMatch[2]}` : null;

    const linhas = [];
    let i = 2;
    let dataMin = null, dataMax = null;
    const registrosLimpos = [];
    for (const r of registros) {
      const desc = (r.title || "").trim();
      if (!desc || /^pagamento recebido$/i.test(desc)) { i++; continue; }
      let estabelecimento = desc;
      const credMatch = desc.match(/^cr[ée]dito de\s*"?(.+?)"?$/i);
      if (credMatch) estabelecimento = credMatch[1];
      let parcelaAtual = 1, parcelaTotal = 1;
      const parcMatch = estabelecimento.match(/^(.*?)\s*-\s*parcela\s*(\d+)\/(\d+)\s*$/i);
      if (parcMatch) { estabelecimento = parcMatch[1].trim(); parcelaAtual = parseInt(parcMatch[2], 10); parcelaTotal = parseInt(parcMatch[3], 10); }
      const valorMes = parseValorCampo(r.amount);
      const data = parseDataCampo(r.date);
      if (data && (!dataMax || data > dataMax)) dataMax = data;
      if (data && (!dataMin || data < dataMin)) dataMin = data;
      registrosLimpos.push({ data, estabelecimento, parcelaAtual, parcelaTotal, valorMes });
      i++;
    }

    // sem nome de arquivo reconhecível: usa o mês seguinte à transação mais recente (padrão
    // comum da Nubank — o que aconteceu em dezembro fecha na fatura de janeiro)
    if (!competenciaAtual && dataMax) {
      const [ano, mes] = dataMax.split("-");
      competenciaAtual = mes === "12" ? `${parseInt(ano, 10) + 1}-01` : `${ano}-${String(parseInt(mes, 10) + 1).padStart(2, "0")}`;
    }

    i = 2;
    for (const reg of registrosLimpos) {
      linhas.push(montarLinha(i, { data: reg.data, estabelecimento: reg.estabelecimento, banco: "Nubank", parcelaAtual: reg.parcelaAtual, parcelaTotal: reg.parcelaTotal, valorMes: reg.valorMes, competenciaOverride: competenciaAtual }));
      i++;
    }

    // registra os fechamentos automaticamente, igual fazemos com o Bradesco — primeira
    // transação = fechamento do mês anterior, última = fechamento desse mês
    if (competenciaAtual && dataMin && dataMax) {
      const [anoAtualF, mesAtualF] = competenciaAtual.split("-");
      const competenciaAnterior = mesAtualF === "01" ? `${parseInt(anoAtualF, 10) - 1}-12` : `${anoAtualF}-${String(parseInt(mesAtualF, 10) - 1).padStart(2, "0")}`;
      setFechamentosParaCriar([
        { banco: "Nubank", competencia: competenciaAnterior, fechamento: dataMin },
        { banco: "Nubank", competencia: competenciaAtual, fechamento: dataMax },
      ]);
    }
    return linhas;
  };

  // Fatura do Bradesco em PDF: usa a posição horizontal (x) de cada palavra pra separar
  // Histórico de Cidade — muito mais confiável do que tentar reconhecer nomes de cidade.
  // O pdf.js às vezes agrupa uma linha inteira (ou vários pedaços dela) num único item de texto,
  // diferente do que eu testei fora do navegador. Pra não depender de como ele decide agrupar,
  // separo qualquer item em palavras, estimando a posição x de cada uma proporcionalmente à
  // largura do bloco original.
  const expandirPalavras = (item) => {
    const texto = item.str;
    const larguraTotal = item.width || (texto.length * 4);
    const partes = [];
    const regex = /\S+/g;
    let m;
    while ((m = regex.exec(texto))) {
      const fracaoInicio = texto.length > 0 ? m.index / texto.length : 0;
      partes.push({ texto: m[0], x: item.transform[4] + fracaoInicio * larguraTotal, y: item.transform[5] });
    }
    return partes;
  };

  const parseBradescoPDF = async (file) => {
    const pdfjsLib = await carregarPdfJs();
    const buf = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: buf }).promise;

    let vencimento = null; // "dd/mm/aaaa"
    let totalOficial = null; // valor total informado na própria fatura, só pra conferência
    let limiteCidade = null;
    let xValor = null; // posição x esperada da coluna de valor (R$)
    const linhasBrutas = [];

    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const content = await page.getTextContent();
      const todosItens = content.items.flatMap(expandirPalavras);

      // "Vencimento" é um rótulo com a data logo abaixo dele (não do lado, na ordem de leitura do
      // texto) — acha por proximidade de posição, não por regex no texto corrido.
      if (!vencimento) {
        const rotulo = todosItens.find((it) => it.texto === "Vencimento");
        if (rotulo) {
          const candidata = todosItens.find((it) =>
            /^\d{2}\/\d{2}\/\d{4}$/.test(it.texto) &&
            Math.abs(it.x - rotulo.x) < 15 &&
            rotulo.y - it.y > 0 && rotulo.y - it.y < 30
          );
          if (candidata) vencimento = candidata.texto;
        }
      }

      // "Total da fatura" funciona igual — só pra mostrar antes de importar e comparar
      // com a soma das linhas lidas (não afeta o resultado, é só conferência)
      if (totalOficial === null) {
        const rotuloTotal = todosItens.find((it) => it.texto === "Total");
        if (rotuloTotal) {
          const candidataTotal = todosItens.find((it) =>
            /^[\d.,]+$/.test(it.texto) && /\d,\d{2}$/.test(it.texto) &&
            Math.abs(it.x - rotuloTotal.x) < 60 &&
            rotuloTotal.y - it.y > 0 && rotuloTotal.y - it.y < 30
          );
          if (candidataTotal) totalOficial = parseValorCampo(candidataTotal.texto);
        }
      }

      // limites das colunas: acha dinamicamente pelas palavras do cabeçalho da tabela
      // ("Cidade" e o "R$" que fica na mesma linha dela) — evita depender de um número fixo.
      if (limiteCidade === null) {
        const cidadeHead = todosItens.find((it) => it.texto === "Cidade");
        if (cidadeHead) {
          limiteCidade = cidadeHead.x - 3;
          const rsHead = todosItens.find((it) => it.texto === "R$" && Math.abs(it.y - cidadeHead.y) < 3);
          xValor = rsHead ? rsHead.x : cidadeHead.x + 130;
        }
      }

      // agrupa por posição vertical com tolerância — sem filtrar por x aqui ainda, pra não
      // arriscar cortar nada; o corte por coluna acontece depois, linha por linha
      const porY = [...todosItens].sort((a, b) => b.y - a.y);
      const grupos = [];
      for (const item of porY) {
        let grupo = grupos.find((g) => Math.abs(g.y - item.y) < 2.5);
        if (!grupo) { grupo = { y: item.y, itens: [] }; grupos.push(grupo); }
        grupo.itens.push(item);
      }
      for (const g of grupos) {
        linhasBrutas.push({ itens: g.itens.sort((a, b) => a.x - b.x) });
      }
    }
    if (!vencimento) throw new Error('não achei "Vencimento" nessa fatura — não parece o formato esperado do Bradesco.');
    if (limiteCidade === null) limiteCidade = 200; // não achou o cabeçalho — usa um valor calibrado nesse modelo
    if (xValor === null) xValor = 330;

    const vMes = vencimento.slice(3, 5);
    const vAno = vencimento.slice(6);
    const competenciaAtual = `${vAno}-${vMes}`;

    const linhas = [];
    let i = 2;
    let dataMin = null, dataMax = null;
    let comDataSemValor = 0;
    const exemplosDescartados = [];
    for (const linha of linhasBrutas) {
      const primeiro = linha.itens[0]?.texto || "";
      if (!/^\d{2}\/\d{2}$/.test(primeiro)) continue;
      const [dd, mm] = primeiro.split("/");

      // o valor é o item numérico mais próximo da posição esperada da coluna R$ — não
      // necessariamente o último item da linha (pode ter texto de outra coluna colado depois)
      const candidatosValor = linha.itens.filter((it) =>
        /^[\d.,]+-?$/.test(it.texto) && /\d/.test(it.texto) && Math.abs(it.x - xValor) < 20
      );
      if (candidatosValor.length === 0) {
        comDataSemValor++;
        if (exemplosDescartados.length < 25) exemplosDescartados.push(linha.itens.map((it) => it.texto).join(" "));
        continue;
      }
      const ultimo = candidatosValor[candidatosValor.length - 1];
      const idxUltimo = linha.itens.indexOf(ultimo);
      const proximoItem = linha.itens[idxUltimo + 1];
      const negativo = ultimo.texto.endsWith("-") || !!(proximoItem && proximoItem.texto.startsWith("-"));
      const valorStr = ultimo.texto.replace(/-$/, "");

      // histórico: só o que está entre a data e a cidade — ignora qualquer coisa na posição
      // do valor em diante (o valor pode não ser literalmente o último item da linha)
      const historico = linha.itens
        .filter((it) => it !== linha.itens[0] && it.x < limiteCidade && it.x < ultimo.x - 5)
        .map((it) => it.texto).join(" ").trim();
      if (!historico) continue;
      if (/pagto\.?\s*por\s*deb/i.test(historico) || /pagamento recebido/i.test(historico)) continue;
      if (/^n[uú]mero do cart[ãa]o/i.test(historico) || /^total (para|da fatura)/i.test(historico)) continue;

      let parcelaAtual = 1, parcelaTotal = 1;
      const parcMatch = historico.match(/(\d{1,2})\/(\d{1,2})\s*$/);
      if (parcMatch && parseInt(parcMatch[2], 10) > 1) { parcelaAtual = parseInt(parcMatch[1], 10); parcelaTotal = parseInt(parcMatch[2], 10); }

      // ano: mês da transação maior que o mês de vencimento (ex: nov/dez pra vencimento em jan) = ano anterior
      const ano = parseInt(mm, 10) > parseInt(vMes, 10) ? String(parseInt(vAno, 10) - 1) : vAno;
      const data = `${ano}-${mm}-${dd}`;
      if (!dataMin || data < dataMin) dataMin = data;
      if (!dataMax || data > dataMax) dataMax = data;

      const valorNum = parseValorCampo(valorStr) * (negativo ? -1 : 1);
      linhas.push(montarLinha(i, { data, estabelecimento: historico, banco: "Bradesco", parcelaAtual, parcelaTotal, valorMes: valorNum, competenciaOverride: competenciaAtual }));
      i++;
    }

    // guarda os dados pra registrar os fechamentos de fatura automaticamente na confirmação
    const somaLida = linhas.reduce((s, l) => s + (l.valorMes || 0), 0);
    setDiagnostico({ gruposEncontrados: linhasBrutas.length, comDataSemValor, exemplosDescartados, somaLida, totalOficial });
    if (dataMin && dataMax) {
      const [anoMin, mesMin] = dataMin.split("-");
      const competenciaAnterior = mesMin === "01" ? `${parseInt(anoMin, 10) - 1}-12` : `${anoMin}-${String(parseInt(mesMin, 10) - 1).padStart(2, "0")}`;
      setFechamentosParaCriar([
        { banco: "Bradesco", competencia: competenciaAnterior, fechamento: dataMin },
        { banco: "Bradesco", competencia: competenciaAtual, fechamento: dataMax },
      ]);
    }
    return linhas;
  };

  const handleFile = async (file) => {
    setErroLeitura("");
    setNomeArquivo(file.name);
    setFechamentosParaCriar(null);
    setDiagnostico(null);
    try {
      const ext = file.name.split(".").pop().toLowerCase();
      let processadas;
      if (ext === "pdf") {
        processadas = await parseBradescoPDF(file);
      } else if (ext === "csv") {
        const inicio = (await file.slice(0, 200).text()).toLowerCase();
        if (inicio.includes("date") && inicio.includes("title") && inicio.includes("amount")) {
          processadas = await parseNubankCSV(file);
        } else {
          processadas = await parseGenericSheet(file);
        }
      } else {
        processadas = await parseGenericSheet(file);
      }
      setLinhas(processadas);
    } catch (e) {
      setErroLeitura("Não consegui ler esse arquivo: " + e.message);
    }
  };

  const parseGenericSheet = async (file) => {
    const XLSX = await import("https://cdn.jsdelivr.net/npm/xlsx@0.18.5/+esm");
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: "array", cellDates: true });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(sheet, { defval: "" });
    return rows.map((row, i) => {
      const data = parseDataCampo(acharCampo(row, "data"));
      const estabelecimento = (acharCampo(row, "estabelecimento") || "").toString().trim();
      const categoriaRaw = acharCampo(row, "categoria");
      const cartaoRaw = acharCampo(row, "cartão", "cartao");
      const banco = acharBanco(cartaoRaw);
      const parc = parseParcelamentoCampo(acharCampo(row, "parcelamento"));
      const valorTotalRaw = acharCampo(row, "valor total");
      const valorMesRaw = acharCampo(row, "valor por mês", "valor por mes", "valor/mês", "valor mês");
      let valorMes = parseValorCampo(valorMesRaw);
      const valorTotal = parseValorCampo(valorTotalRaw);
      if (!valorMes && valorTotal) valorMes = valorTotal / (parc.total || 1);
      return montarLinha(i + 2, { data, estabelecimento, banco, parcelaAtual: parc.atual, parcelaTotal: parc.total, valorMes, categoriaRaw });
    });
  };

  const validas = (linhas || []).filter((l) => l.erros.length === 0);
  const invalidas = (linhas || []).filter((l) => l.erros.length > 0);

  const confirmar = async () => {
    setImportando(true);
    try {
      if (modo === "pendente") {
        // entra cru, igual chegaria da Pluggy — a sugestão de nome/categoria acontece
        // normalmente quando você for aprovar cada uma
        const rows = validas.map((l) => ({
          data: l.data,
          estabelecimento: l.estabelecimento,
          valor: l.valorMes,
          tipo: "Crédito",
          banco: l.banco,
          user_id: userId,
          status: "pendente_estabelecimento",
          category_id: null,
          merchant_id: null,
          parcela_atual: l.parcelaAtual,
          parcela_total: l.parcelaTotal,
          competencia_override: l.competenciaOverride || null,
        }));
        const { data: inseridas, error } = await supabase.from("transactions").insert(rows).select();
        if (error) { setError(error.message); setImportando(false); return; }
        if (fechamentosParaCriar) {
          for (const f of fechamentosParaCriar) {
            const { error: fErr } = await supabase
              .from("fechamentos_fatura")
              .upsert({ banco: f.banco, competencia: f.competencia, fechamento: f.fechamento, user_id: userId }, { onConflict: "banco,competencia,user_id" });
            if (fErr) { setError("Transações importadas, mas não consegui registrar o fechamento da fatura: " + fErr.message); }
          }
        }
        onImported(inseridas || []);
        return;
      }
      // resolve/upsert um estabelecimento por vez (nomes distintos), pra pegar o id de cada merchant
      const nomesUnicos = [...new Set(validas.map((l) => titleCase(l.estabelecimento)))];
      const merchantIdPorNome = {};
      for (const nome of nomesUnicos) {
        const catId = validas.find((l) => titleCase(l.estabelecimento) === nome)?.categoryId;
        const { data: m, error: mErr } = await supabase
          .from("merchants")
          .upsert({ name: nome, category_id: catId, user_id: userId }, { onConflict: "name,user_id" })
          .select()
          .single();
        if (mErr) { setError(mErr.message); setImportando(false); return; }
        merchantIdPorNome[nome] = m.id;
      }
      const rows = validas.map((l) => ({
        data: l.data,
        estabelecimento: titleCase(l.estabelecimento),
        valor: l.valorMes,
        tipo: "Crédito",
        banco: l.banco,
        user_id: userId,
        status: "categorizado",
        category_id: l.categoryId,
        merchant_id: merchantIdPorNome[titleCase(l.estabelecimento)],
        parcela_atual: l.parcelaAtual,
        parcela_total: l.parcelaTotal,
      }));
      const { data: inseridas, error } = await supabase.from("transactions").insert(rows).select();
      if (error) { setError(error.message); setImportando(false); return; }
      onImported(inseridas || []);
    } finally {
      setImportando(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><h3>Importar fatura</h3><button onClick={onClose}><X size={18} /></button></div>
        <div className="import-mode-toggle">
          <label><input type="radio" checked={modo === "pendente"} onChange={() => { setModo("pendente"); setLinhas(null); setFechamentosParaCriar(null); }} /> Como pendente (revisar depois, com sugestão automática)</label>
          <label><input type="radio" checked={modo === "categorizado"} onChange={() => { setModo("categorizado"); setLinhas(null); setFechamentosParaCriar(null); }} /> Já categorizado (a planilha já tem a categoria certa)</label>
        </div>
        <p className="modal-hint">
          Reconhece direto: fatura em <strong>PDF do Bradesco</strong>, extrato em <strong>CSV da Nubank</strong> (exportado pelo app do banco), ou planilha própria.
        </p>
        <p className="modal-hint">
          {modo === "pendente"
            ? "Planilha própria — colunas esperadas: Data, Estabelecimento, Cartão, Parcelamento (ex: 1/12), Valor por Mês (Categoria e Valor Total são ignorados aqui)."
            : "Planilha própria — colunas esperadas: Data, Estabelecimento, Categoria, Cartão, Parcelamento (ex: 1/12), Valor Total, Valor por Mês."}
        </p>
        <input type="file" accept=".xlsx,.xls,.csv,.pdf" onChange={(e) => e.target.files[0] && handleFile(e.target.files[0])} />
        {erroLeitura && <p style={{ color: "var(--warn)", fontSize: 12 }}>{erroLeitura}</p>}
        {linhas && (
          <>
            <p className="modal-hint">
              {nomeArquivo}: {validas.length} linha(s) prontas pra importar{invalidas.length > 0 ? `, ${invalidas.length} com problema` : ""}.
            </p>
            <p className="modal-hint" style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 13 }}>
              Soma das linhas: {currency(validas.reduce((s, l) => s + (l.valorMes || 0), 0))}
              {diagnostico?.totalOficial != null && (
                <>
                  {" "}· Total informado na fatura: {currency(diagnostico.totalOficial)}
                  {Math.abs(validas.reduce((s, l) => s + (l.valorMes || 0), 0) - diagnostico.totalOficial) < 0.02
                    ? <span style={{ color: "var(--ok)" }}> ✓ bate</span>
                    : <span style={{ color: "var(--warn)" }}> ⚠ não bate</span>}
                </>
              )}
            </p>
            {fechamentosParaCriar && (
              <p className="modal-hint" style={{ color: "var(--gold)" }}>
                Vai registrar os fechamentos: {fechamentosParaCriar.map((f) => `${displayBanco(f.banco)} ${f.competencia} = ${f.fechamento.slice(8, 10)}/${f.fechamento.slice(5, 7)}/${f.fechamento.slice(0, 4)}`).join(" · ")}
              </p>
            )}
            {diagnostico && (
              <p className="modal-hint">
                Diagnóstico: {diagnostico.gruposEncontrados} linha(s) de texto agrupadas no total, {diagnostico.comDataSemValor} com data reconhecida mas sem valor válido no final (descartadas).
              </p>
            )}
            {diagnostico?.exemplosDescartados?.length > 0 && (
              <div className="import-errors">
                {diagnostico.exemplosDescartados.map((t, idx) => (
                  <div key={idx} className="import-error-row">{t}</div>
                ))}
              </div>
            )}
            {invalidas.length > 0 && (
              <div className="import-errors">
                {invalidas.map((l) => (
                  <div key={l.linha} className="import-error-row">Linha {l.linha}: {l.erros.join(", ")}</div>
                ))}
              </div>
            )}
            <button className="submit-btn" disabled={validas.length === 0 || importando} onClick={confirmar}>
              {importando ? "Importando…" : `Importar ${validas.length} transação(ões)`}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function AddRawModal({ tipos, bancos, categories, fechamentosFatura, onClose, onSave }) {
  const today = new Date().toISOString().slice(0, 10);
  const [data, setData] = useState(today);
  const [estabelecimento, setEstabelecimento] = useState("");
  const [categoryId, setCategoryId] = useState(categories[0]?.id || "");
  const [tipo, setTipo] = useState(tipos[0]);
  const [banco, setBanco] = useState(bancos[0]);
  const [fatura, setFatura] = useState(monthKey(new Date()));
  const [parcelaAtual, setParcelaAtual] = useState(1);
  const [parcelaTotal, setParcelaTotal] = useState(1);
  const [valorTotal, setValorTotal] = useState("");
  const [valorMes, setValorMes] = useState("");

  const onChangeValorTotal = (v) => {
    setValorTotal(v);
    const num = parseFloat(v.replace(",", "."));
    if (!isNaN(num) && parcelaTotal > 0) setValorMes((num / parcelaTotal).toFixed(2).replace(".", ","));
  };
  const onChangeValorMes = (v) => {
    setValorMes(v);
    const num = parseFloat(v.replace(",", "."));
    if (!isNaN(num)) setValorTotal((num * parcelaTotal).toFixed(2).replace(".", ","));
  };
  const onChangeParcelaTotal = (n) => {
    setParcelaTotal(n);
    const mesNum = parseFloat(valorMes.replace(",", "."));
    if (!isNaN(mesNum)) setValorTotal((mesNum * n).toFixed(2).replace(".", ","));
  };

  const submit = (e) => {
    e.preventDefault();
    if (!estabelecimento || !valorMes || !categoryId) return;
    onSave({
      data, estabelecimento, valor: valorMes.replace(",", "."), tipo, banco,
      categoryId, competenciaOverride: fatura, parcelaAtual, parcelaTotal,
    });
  };

  // Cola uma transação copiada do app (formato "Rótulo: valor" por linha) e preenche o
  // formulário inteiro sozinho — não mexe em nada se o texto colado não for desse formato.
  const parseValorColado = (v) => {
    const s = (v || "").replace(/[R$\s]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
    return parseFloat(s) || 0;
  };
  const onPasteForm = (e) => {
    const texto = e.clipboardData.getData("text/plain");
    if (!/estabelecimento\s*:/i.test(texto) || !/data\s*:/i.test(texto)) return; // não parece nosso formato, deixa colar normal
    e.preventDefault();
    const linhas = {};
    texto.split("\n").forEach((linha) => {
      const m = linha.match(/^([^:]+):\s*(.*)$/);
      if (m) linhas[m[1].trim().toLowerCase()] = m[2].trim();
    });

    if (linhas["data"]) {
      const dm = linhas["data"].match(/(\d{2})\/(\d{2})\/(\d{2,4})/);
      if (dm) setData(`${dm[3].length === 2 ? "20" + dm[3] : dm[3]}-${dm[2]}-${dm[1]}`);
    }
    if (linhas["cartão"]) {
      const b = bancos.find((bb) => displayBanco(bb).toLowerCase() === linhas["cartão"].toLowerCase());
      if (b) setBanco(b);
    }
    let parcelaTotalColada = parcelaTotal;
    if (linhas["parcela"]) {
      const pm = linhas["parcela"].match(/(\d+)\s*\/\s*(\d+)/);
      if (pm) {
        setParcelaAtual(parseInt(pm[1], 10));
        parcelaTotalColada = parseInt(pm[2], 10);
        setParcelaTotal(parcelaTotalColada);
      }
    }
    if (linhas["estabelecimento"]) {
      setEstabelecimento(linhas["estabelecimento"].replace(/\s*-\s*pix no cr[ée]dito\s*$/i, "").trim());
    }
    if (linhas["categoria"]) {
      const cat = categories.find((c) => c.name.toLowerCase() === linhas["categoria"].toLowerCase());
      if (cat) setCategoryId(cat.id);
    }
    if (linhas["fatura"] && /^\d{4}-\d{2}$/.test(linhas["fatura"])) setFatura(linhas["fatura"]);
    const valorMesColado = linhas["valor/mês"] || linhas["valor por mês"];
    if (valorMesColado) {
      const vNum = parseValorColado(valorMesColado);
      setValorMes(vNum.toFixed(2).replace(".", ","));
      setValorTotal((vNum * parcelaTotalColada).toFixed(2).replace(".", ","));
    } else if (linhas["valor total"]) {
      const vNum = parseValorColado(linhas["valor total"]);
      setValorTotal(vNum.toFixed(2).replace(".", ","));
      setValorMes((vNum / (parcelaTotalColada || 1)).toFixed(2).replace(".", ","));
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={submit} onPaste={onPasteForm}>
        <div className="modal-head"><h3>Nova transação</h3><button type="button" onClick={onClose}><X size={18} /></button></div>
        <p className="modal-hint">Dica: cole (Ctrl+V) uma transação copiada do app em qualquer campo pra preencher tudo de uma vez.</p>
        <label>Data<input type="date" value={data} onChange={(e) => setData(e.target.value)} required /></label>
        <label>Estabelecimento<input type="text" placeholder="Ex: IFOOD, SMARTFIT, COELBA" value={estabelecimento} onChange={(e) => setEstabelecimento(e.target.value)} required /></label>
        <label>Categoria
          <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} required>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label>Tipo
          <select value={tipo} onChange={(e) => setTipo(e.target.value)}>
            {tipos.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
        <label>Cartão
          <select value={banco} onChange={(e) => setBanco(e.target.value)}>
            {bancos.map((b) => <option key={b} value={b}>{displayBanco(b)}</option>)}
          </select>
        </label>
        <label>Fatura<input type="month" value={fatura} onChange={(e) => setFatura(e.target.value)} required /></label>
        <label>Parcelamento
          <span className="tx-parcela-edit" style={{ justifyContent: "flex-start" }}>
            <input className="tx-parcela-input" type="number" min="1" value={parcelaAtual} onFocus={(e) => e.target.select()} onChange={(e) => setParcelaAtual(parseInt(e.target.value) || 1)} />
            <span>/</span>
            <input className="tx-parcela-input" type="number" min="1" value={parcelaTotal} onFocus={(e) => e.target.select()} onChange={(e) => onChangeParcelaTotal(parseInt(e.target.value) || 1)} />
          </span>
        </label>
        <label>Valor Total (R$)<input type="text" inputMode="decimal" placeholder="0,00" value={valorTotal} onChange={(e) => onChangeValorTotal(e.target.value)} /></label>
        <label>Valor / mês (R$)<input type="text" inputMode="decimal" placeholder="0,00" value={valorMes} onChange={(e) => onChangeValorMes(e.target.value)} required /></label>
        <button type="submit" className="submit-btn">Adicionar</button>
      </form>
    </div>
  );
}

function ContaForm() {
  const [email, setEmail] = useState("");
  const [novaSenha, setNovaSenha] = useState("");
  const [confirmaSenha, setConfirmaSenha] = useState("");
  const [msg, setMsg] = useState("");
  const [erro, setErro] = useState("");
  const [salvandoEmail, setSalvandoEmail] = useState(false);
  const [salvandoSenha, setSalvandoSenha] = useState(false);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setEmail(data?.user?.email || ""));
  }, []);

  const salvarEmail = async () => {
    setErro(""); setMsg(""); setSalvandoEmail(true);
    const { error } = await supabase.auth.updateUser({ email });
    setSalvandoEmail(false);
    if (error) setErro(error.message);
    else setMsg("Enviamos um link de confirmação pro novo e-mail.");
  };

  const salvarSenha = async () => {
    setErro(""); setMsg("");
    if (novaSenha.length < 6) { setErro("A senha precisa ter pelo menos 6 caracteres."); return; }
    if (novaSenha !== confirmaSenha) { setErro("As senhas não coincidem."); return; }
    setSalvandoSenha(true);
    const { error } = await supabase.auth.updateUser({ password: novaSenha });
    setSalvandoSenha(false);
    if (error) setErro(error.message);
    else { setMsg("Senha atualizada."); setNovaSenha(""); setConfirmaSenha(""); }
  };

  return (
    <div>
      {msg && <p style={{ color: "var(--ok)", fontSize: 12 }}>{msg}</p>}
      {erro && <p style={{ color: "var(--danger)", fontSize: 12 }}>{erro}</p>}
      <label>E-mail
        <div style={{ display: "flex", gap: 8 }}>
          <input className="tx-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <button className="submit-btn" style={{ padding: "6px 14px" }} onClick={salvarEmail} disabled={salvandoEmail}>Salvar</button>
        </div>
      </label>
      <label style={{ marginTop: 10, display: "block" }}>Nova senha
        <input className="tx-input" type="password" placeholder="Deixe em branco pra não trocar" value={novaSenha} onChange={(e) => setNovaSenha(e.target.value)} />
      </label>
      <label style={{ marginTop: 6, display: "block" }}>Confirmar nova senha
        <div style={{ display: "flex", gap: 8 }}>
          <input className="tx-input" type="password" value={confirmaSenha} onChange={(e) => setConfirmaSenha(e.target.value)} />
          <button className="submit-btn" style={{ padding: "6px 14px" }} onClick={salvarSenha} disabled={salvandoSenha || !novaSenha}>Salvar</button>
        </div>
      </label>
    </div>
  );
}

function SyncOpcoesModal({ onClose, onSync }) {
  const [banco, setBanco] = useState("ambos");
  const [dataInicio, setDataInicio] = useState("");
  const [dataFim, setDataFim] = useState("");

  const confirmar = () => {
    onSync({
      banco: banco === "ambos" ? null : banco,
      dataInicio: dataInicio || null,
      dataFim: dataFim || null,
    });
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><h3>Sincronizar período específico</h3><button onClick={onClose}><X size={18} /></button></div>
        <p className="modal-hint">Deixa em branco pra usar o padrão (desde o início do ano). Escolher um período mais curto deixa a sincronização mais rápida.</p>
        <label>Cartão
          <select className="tx-input" value={banco} onChange={(e) => setBanco(e.target.value)}>
            <option value="ambos">Nubank + Bradesco</option>
            <option value="Nubank">Só Nubank</option>
            <option value="Bradesco">Só Bradesco</option>
          </select>
        </label>
        <label>Data início<input className="tx-input" type="date" value={dataInicio} onChange={(e) => setDataInicio(e.target.value)} /></label>
        <label>Data fim<input className="tx-input" type="date" value={dataFim} onChange={(e) => setDataFim(e.target.value)} /></label>
        <button className="submit-btn" onClick={confirmar}>Sincronizar</button>
      </div>
    </div>
  );
}

function SettingsModal({ fechamentosFatura, onSaveFechamento, onDeleteFechamento, merchants, patterns, categories, onDeletePattern, onClose }) {
  const [banco, setBanco] = useState("Nubank");
  const [competencia, setCompetencia] = useState(monthKey(new Date()));
  const [fechamento, setFechamento] = useState("");

  const submitFechamento = (e) => {
    e.preventDefault();
    if (!fechamento) return;
    onSaveFechamento({ banco, competencia, fechamento: new Date(fechamento).toISOString() });
    setFechamento("");
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><h3>Configurações</h3><button onClick={onClose}><X size={18} /></button></div>

        <p className="modal-hint">Cada fatura pode ter uma data de fechamento diferente (por causa de feriados e fins de semana). Cadastre o fechamento de cada mês aqui.</p>
        <form onSubmit={submitFechamento} style={{ display: "grid", gap: 10 }}>
          <label>Banco
            <select value={banco} onChange={(e) => setBanco(e.target.value)}>
              <option value="Nubank">NuBank</option>
              <option value="Bradesco">Bradesco</option>
            </select>
          </label>
          <label>Mês da fatura
            <input type="month" value={competencia} onChange={(e) => setCompetencia(e.target.value)} />
          </label>
          <label>Data do fechamento
            <input type="date" value={fechamento} onChange={(e) => setFechamento(e.target.value)} required />
          </label>
          <button type="submit" className="submit-btn">Salvar fechamento</button>
        </form>

        <p className="modal-hint" style={{ marginTop: 8 }}>Fechamentos cadastrados ({fechamentosFatura.length})</p>
        <div className="rules-list">
          {fechamentosFatura.length === 0 && <p className="empty" style={{ padding: "8px 0" }}>Nenhum ainda.</p>}
          {[...fechamentosFatura].sort((a, b) => b.competencia.localeCompare(a.competencia)).map((f) => (
            <div key={f.id} className="rule-row">
              <span>{displayBanco(f.banco)} · {f.competencia}</span>
              <span className="of">{new Date(f.fechamento).toLocaleDateString("pt-BR", { timeZone: "UTC" })}</span>
              <button className="ledger-remove" onClick={() => onDeleteFechamento(f.id)} aria-label="Apagar fechamento"><X size={13} /></button>
            </div>
          ))}
        </div>

        <p className="modal-hint" style={{ marginTop: 8 }}>Estabelecimentos conhecidos ({merchants.length})</p>
        <div className="rules-list">
          {merchants.length === 0 && <p className="empty" style={{ padding: "8px 0" }}>Nenhum ainda — vão surgindo conforme você aprova transações.</p>}
          {merchants.map((m) => {
            const cat = categories.find((c) => c.id === m.categoryId);
            const mPatterns = patterns.filter((p) => p.merchantId === m.id);
            return (
              <div key={m.id} style={{ marginBottom: 8 }}>
                <div className="rule-row">
                  <strong>{m.name}</strong>
                  <span className="of">{cat?.name}</span>
                </div>
                {mPatterns.map((p) => (
                  <div key={p.pattern} className="rule-row" style={{ paddingLeft: 10 }}>
                    <span className="of">↳ "{p.pattern}"</span>
                    <button className="ledger-remove" onClick={() => onDeletePattern(p.pattern)} aria-label="Apagar padrão"><X size={13} /></button>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function Root() {
  return (
    <style>{`
      :root {
        --bg: #FFF7F8; --surface: #FFFFFF; --surface-2: #FCE8EE;
        --text: #1F2937; --muted: #6B7280; --ok: #22C55E; --warn: #FFA07A; --danger: #E5484D;
        --gold: #C23B6B; --secondary: #F78DA7; --info: #8B5CF6; --line: #E6E6EA;
        --shadow: 0 1px 3px rgba(31,41,55,0.08), 0 1px 2px rgba(31,41,55,0.05);
      }
      .app[data-theme="dark"] {
        --bg: #111318; --surface: #191C23; --surface-2: #222630;
        --text: #F8F7F8; --muted: #A8A8B0; --ok: #4ADE80; --warn: #FFA07A; --danger: #E5484D;
        --gold: #E05283; --secondary: #F78DA7; --info: #A78BFA; --line: #30333B;
        --shadow: 0 1px 3px rgba(0,0,0,0.3), 0 1px 2px rgba(0,0,0,0.24);
      }
      body { margin: 0; background: var(--bg); }
      .app { background: var(--bg); color: var(--text); font-family: 'IBM Plex Sans', Inter, sans-serif; padding: 28px 20px 60px; max-width: 720px; margin: 0 auto; min-height: 100vh; overflow-x: hidden; box-sizing: border-box; transition: background 0.15s ease, color 0.15s ease; }
      .header { display: flex; justify-content: space-between; align-items: flex-end; margin-bottom: 18px; flex-wrap: wrap; gap: 12px; }
      .eyebrow { font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase; color: var(--muted); margin: 0 0 4px; }
      h1 { font-size: 28px; margin: 0; font-weight: 600; }
      .header-actions { display: flex; align-items: center; gap: 10px; }
      .privacy-controls { display: flex; gap: 6px; }
      .privacy-btn.active { color: var(--gold); border-color: var(--gold); }
      .mask-wrap { display: inline-flex; align-items: center; gap: 3px; user-select: none; -webkit-user-select: none; touch-action: none; }
      .mask-text { letter-spacing: 1px; }
      .mask-text.mono { font-family: 'IBM Plex Mono', monospace; }
      .mask-peek { background: none; border: none; color: var(--muted); cursor: pointer; padding: 2px; display: inline-flex; user-select: none; -webkit-user-select: none; touch-action: none; }
      .mask-peek:hover { color: var(--text); }
      .icon-btn { background: var(--surface); border: 1px solid var(--line); color: var(--text); border-radius: 999px; padding: 8px; display: flex; cursor: pointer; box-shadow: var(--shadow); }
      .icon-btn:disabled { opacity: 0.35; cursor: default; }
      .connect-btn { width: auto; gap: 6px; padding: 8px 14px; font-size: 12px; font-weight: 600; color: var(--gold); border-color: var(--gold); }
      .connect-btn:disabled { opacity: 0.6; cursor: default; }
      .spin { animation: spin 1s linear infinite; }
      @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
      .income-card { background: var(--surface); border: 1px solid var(--ok); border-radius: 14px; padding: 18px; margin-bottom: 20px; }
      .month-nav { display: flex; align-items: center; gap: 10px; background: var(--surface); border: 1px solid var(--line); border-radius: 999px; padding: 6px 14px; font-size: 14px; }
      .month-nav button { background: none; border: none; color: var(--text); cursor: pointer; display: flex; padding: 2px; }
      .banner { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-radius: 8px; font-size: 13px; margin-bottom: 12px; }
      .banner-error { background: rgba(229,72,77,0.12); border: 1px solid var(--danger); color: var(--danger); }
      .selecao-bar { position: sticky; top: 8px; z-index: 20; display: flex; align-items: center; gap: 10px; background: var(--surface-2); border: 1px solid var(--gold); border-radius: 10px; padding: 8px 14px; margin-bottom: 12px; font-size: 12px; color: var(--text); }
      .banner-pending { background: var(--surface-2); border: 1px solid var(--gold); color: var(--gold); font-weight: 600; }
      .header-left { display: flex; align-items: center; gap: 12px; }
      .menu-btn { flex-shrink: 0; }
      .menu-backdrop { position: fixed; inset: 0; z-index: 50; background: rgba(0,0,0,0.25); }
      .secao-menu { position: absolute; top: 70px; left: 20px; background: var(--surface); border: 1px solid var(--line); border-radius: 14px; box-shadow: 0 12px 32px rgba(0,0,0,0.25); padding: 8px; display: flex; flex-direction: column; gap: 2px; min-width: 200px; }
      .secao-menu-item { text-align: left; background: none; border: none; color: var(--text); font-size: 14px; font-weight: 500; padding: 11px 14px; border-radius: 9px; cursor: pointer; }
      .secao-menu-item.active { background: var(--surface-2); color: var(--gold); font-weight: 700; }
      .secao-menu-item:not(.active):hover { background: var(--surface-2); }
      .grafico-linha-wrap { position: relative; }
      .grafico-linha-svg-area { position: relative; }
      .grafico-linha-ponto { position: absolute; width: 8px; height: 8px; border-radius: 50%; background: var(--gold); border: 2px solid var(--surface); transform: translate(-50%, -50%); pointer-events: none; box-shadow: var(--shadow); }
      .grafico-linha-svg { width: 100%; height: 130px; overflow: visible; }
      .grafico-linha-svg circle { cursor: pointer; }
      .grafico-linha-labels { display: flex; justify-content: space-between; margin-top: 4px; }
      .evolucao-label { font-size: 10px; color: var(--muted); }
      .grafico-linha-tooltip { position: absolute; top: 0; transform: translateX(-50%); background: var(--surface-2); border: 1px solid var(--line); border-radius: 6px; padding: 5px 9px; font-size: 11px; color: var(--text); box-shadow: var(--shadow); pointer-events: none; white-space: nowrap; line-height: 1.4; }
      .banco-conectado-list { display: flex; flex-direction: column; gap: 6px; margin: 6px 0; }
      .banco-conectado-item { display: flex; align-items: center; gap: 8px; background: var(--surface-2); border-radius: 8px; padding: 8px 12px; font-size: 13px; color: var(--text); }
      .status-geral-grid { display: flex; gap: 24px; flex-wrap: wrap; }
      .status-bloco { padding: 14px; background: var(--surface-2); border-radius: 12px; }
      .status-geral-item { display: flex; flex-direction: column; gap: 4px; }
      .status-geral-label { font-size: 12px; color: var(--muted); }
      .status-geral-valor { font-family: 'IBM Plex Mono', monospace; font-size: 22px; font-weight: 600; }
      .link-btn { background: none; border: none; color: var(--gold); font-size: 12px; font-weight: 600; cursor: pointer; padding: 6px 0; }
      .link-btn:hover { text-decoration: underline; }
      .cartao-resumo-linha { border-bottom: 1px dashed var(--line); padding: 4px 0; }
      .cartao-resumo-head { width: 100%; display: flex; align-items: center; gap: 8px; background: none; border: none; color: var(--text); font-size: 13px; padding: 6px 0; cursor: pointer; }
      .cartao-resumo-nome { flex: 1; text-align: left; font-weight: 600; }
      .cartao-resumo-valor { font-family: 'IBM Plex Mono', monospace; }
      .cartao-resumo-detalhe { display: flex; flex-direction: column; gap: 4px; padding: 2px 0 10px 22px; font-size: 12px; color: var(--muted); }
      .cartao-resumo-detalhe div { display: flex; justify-content: space-between; }
      .grupo-linha { margin-bottom: 18px; }
      .grupo-linha-head { width: 100%; display: flex; align-items: center; gap: 8px; background: none; border: none; color: var(--text); padding: 6px 0; cursor: pointer; }
      .grupo-linha-nome { flex: 1; text-align: left; font-weight: 700; font-size: 14px; }
      .grupo-categorias { margin: 12px 0 0 20px; padding-left: 10px; border-left: 2px solid var(--line); }
      .categoria-linha { margin-bottom: 12px; }
      .categoria-linha-head { width: 100%; display: flex; align-items: center; gap: 6px; background: none; border: none; color: var(--text); padding: 4px 0; cursor: pointer; }
      .categoria-transacoes { margin: 8px 0 0 19px; display: flex; flex-direction: column; gap: 4px; }
      .categoria-transacao-item { display: grid; grid-template-columns: 40px 1fr auto; gap: 8px; font-size: 11px; color: var(--muted); padding: 3px 0; }
      .categoria-transacao-nome { color: var(--text); }
      .ledger-head { display: flex; justify-content: flex-end; align-items: center; }
      .add-btn { display: flex; align-items: center; gap: 6px; background: var(--gold); color: #FFFFFF; border: none; border-radius: 999px; padding: 8px 16px; font-size: 13px; font-weight: 600; cursor: pointer; box-shadow: var(--shadow); }
      .section-title { display: flex; align-items: center; gap: 8px; font-size: 17px; font-weight: 600; margin: 0 0 14px; }
      .view-tabs { display: flex; gap: 8px; margin-bottom: 18px; }
      .subview-tabs { display: flex; align-items: center; gap: 8px; margin-bottom: 14px; }
      .subtab-btn { background: none; border: 1px solid var(--line); color: var(--muted); border-radius: 999px; padding: 5px 12px; font-size: 12px; cursor: pointer; }
      .subtab-btn.active { background: var(--surface-2); color: var(--text); border-color: var(--ok); font-weight: 600; }
      .reset-btn { display: flex; align-items: center; gap: 4px; margin-left: auto; color: var(--warn); border-color: var(--warn); }
      .tab-btn { background: var(--surface); border: 1px solid var(--line); color: var(--muted); border-radius: 999px; padding: 8px 16px; font-size: 13px; cursor: pointer; }
      .tab-btn.active { background: var(--surface-2); color: var(--text); border-color: var(--gold); font-weight: 600; }
      .checkbox { display: flex; align-items: center; gap: 5px; font-size: 12px; color: var(--muted); }
      .confirm-btn { background: var(--gold); border: none; border-radius: 999px; padding: 6px; display: flex; cursor: pointer; color: #FFFFFF; }
      .confirm-btn:disabled { opacity: 0.5; cursor: default; }
      .bank-group { background: var(--surface); border: 1px solid var(--line); border-radius: 16px; padding: 18px; margin-bottom: 20px; box-sizing: border-box; box-shadow: var(--shadow); }
      .bank-group-total { border-color: var(--gold); background: rgba(201,162,75,0.06); }
      .fatura-summary { display: flex; gap: 18px; flex-wrap: wrap; font-size: 12px; color: var(--muted); margin: 4px 0 14px; padding-bottom: 12px; border-bottom: 1px solid var(--line); }
      .search-summary { font-size: 12px; color: var(--muted); background: var(--surface-2); border: 1px solid var(--line); border-radius: 10px; padding: 8px 14px; margin-bottom: 14px; }
      .search-summary strong { color: var(--gold); font-family: 'IBM Plex Mono', monospace; margin: 0 2px; }
      .fatura-summary strong { color: var(--text); font-family: 'IBM Plex Mono', monospace; margin-left: 4px; }
      .tx-subhead { font-size: 12px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.05em; margin: 16px 0 6px; }
      .tx-subhead-row { display: flex; align-items: center; justify-content: space-between; margin: 16px 0 6px; flex-wrap: wrap; gap: 8px; }
      .tx-subhead-row .tx-subhead { margin: 0; }
      .tx-collapse-btn { display: flex; align-items: center; gap: 6px; background: none; border: none; cursor: pointer; padding: 4px 0; color: var(--muted); }
      .tx-collapse-btn:hover { color: var(--text); }
      .tx-collapse-btn .tx-subhead { margin: 0; }
      .tx-collapse-count { font-size: 11px; color: var(--muted); }
      .filter-row { display: flex; gap: 6px; flex-wrap: wrap; }
      .multi-filter { position: relative; }
      .multi-filter-panel { position: absolute; top: calc(100% + 4px); left: 0; right: auto; z-index: 30; background: var(--surface-2); border: 1px solid var(--line); border-radius: 8px; padding: 8px; width: max-content; min-width: 140px; max-width: min(220px, 80vw); max-height: 220px; overflow-y: auto; display: grid; gap: 4px; box-shadow: 0 8px 24px rgba(0,0,0,0.4); }
      .multi-filter-actions { display: flex; justify-content: space-between; padding-bottom: 4px; border-bottom: 1px dashed var(--line); margin-bottom: 4px; }
      .multi-filter-option { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--text); white-space: nowrap; }
      .filter-select { background: var(--surface-2); border: 1px solid var(--line); border-radius: 999px; padding: 4px 10px; color: var(--muted); font-size: 11px; font-family: inherit; }
      .filter-input { background: var(--surface-2); border: 1px solid var(--line); border-radius: 999px; padding: 4px 10px; color: var(--text); font-size: 11px; font-family: inherit; width: 120px; }
      .pendentes-cards { display: grid; gap: 10px; }
      .approval-card { background: rgba(201,162,75,0.08); border: 1px solid var(--gold); border-radius: 10px; padding: 12px; display: grid; gap: 10px; }
      .approval-card-editing { background: rgba(95,163,119,0.08); border-color: var(--ok); }
      .duplicate-warning { background: rgba(193,97,61,0.15); border: 1px solid var(--warn); border-radius: 8px; padding: 8px 10px; font-size: 12px; color: var(--warn); }
      .duplicate-warning-head { display: flex; align-items: center; gap: 8px; }
      .duplicate-warning-list { display: grid; gap: 3px; margin-top: 6px; padding-top: 6px; border-top: 1px dashed var(--warn); }
      .duplicate-warning-item { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; font-size: 11px; color: var(--text); padding: 3px 0; }
      .approval-top { display: flex; gap: 10px; align-items: flex-start; }
      .approval-bottom { display: flex; gap: 10px; align-items: flex-end; flex-wrap: wrap; }
      .approval-field { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
      .approval-field label { font-size: 10px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
      .approval-field-grow { flex: 1; }
      .escopo-radios { display: flex; gap: 14px; flex-wrap: wrap; font-size: 12px; color: var(--text); }
      .escopo-radios label { display: flex; align-items: center; gap: 4px; cursor: pointer; }
      .excluir-popup { position: absolute; top: calc(100% + 4px); right: 0; z-index: 40; background: var(--surface-2); border: 1px solid var(--warn); border-radius: 10px; padding: 12px 14px; box-shadow: 0 8px 24px rgba(0,0,0,0.5); display: flex; flex-direction: column; gap: 6px; min-width: 200px; font-size: 12px; }
      .excluir-popup p { margin: 0 0 2px; font-weight: 600; color: var(--text); }
      .excluir-popup label { display: flex; align-items: center; gap: 6px; cursor: pointer; color: var(--text); }
      .excluir-popup-actions { display: flex; gap: 8px; margin-top: 6px; }
      .estab-autocomplete { position: relative; }
      .estab-suggestions { position: absolute; top: calc(100% + 2px); left: 0; right: 0; z-index: 30; background: var(--surface-2); border: 1px solid var(--line); border-radius: 8px; max-height: 180px; overflow-y: auto; box-shadow: 0 8px 24px rgba(0,0,0,0.4); }
      .estab-suggestion { display: block; width: 100%; text-align: left; background: none; border: none; color: var(--text); font-size: 12px; font-family: inherit; padding: 7px 10px; cursor: pointer; }
      .estab-suggestion:hover { background: var(--surface); }
      .approval-field-parcela { min-width: 70px; }
      .approval-actions { display: flex; gap: 6px; margin-left: auto; align-items: center; }
      .tx-valor-total { font-family: 'IBM Plex Mono', monospace; font-weight: 600; font-size: 13px; padding: 6px 0; display: block; }
      .tx-list { display: grid; gap: 2px; }
      .tx-row { display: grid; grid-template-columns: 58px 1.5fr 1fr 0.7fr 0.6fr 0.8fr 0.8fr 18px 18px 18px; align-items: center; gap: 4px; padding: 7px 0; border-bottom: 1px dashed var(--line); font-size: 11px; min-width: 0; -webkit-user-select: all; user-select: all; -webkit-touch-callout: default; }
      .tx-row button, .tx-row input { -webkit-user-select: auto; user-select: auto; }
      .tx-row-banco { grid-template-columns: 58px 64px 1.4fr 1fr 0.7fr 0.6fr 0.8fr 0.8fr 18px 18px 18px; }
      .tx-row-conferido { grid-template-columns: 58px 1.5fr 1fr 0.7fr 0.6fr 0.8fr 0.8fr 18px 18px 18px 20px; }
      .conferido-check { width: 15px; height: 15px; cursor: pointer; justify-self: center; }
      .pix-badge { flex-shrink: 0; font-size: 8px; text-transform: uppercase; letter-spacing: 0.03em; background: rgba(201,162,75,0.18); color: var(--gold); border-radius: 4px; padding: 1px 4px; margin-left: 5px; vertical-align: middle; }
      .tx-row-head { border-bottom: 1px solid var(--line); padding-bottom: 8px; margin-bottom: 2px; }
      .tx-cell { text-align: center; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
      .tx-cell-estab { font-weight: 500; text-align: left; display: flex; align-items: center; overflow: hidden; white-space: nowrap; }
      .tx-estab-nome { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
      .tx-cell-mono { font-family: 'IBM Plex Mono', monospace; }
      .tx-head-btn { background: none; border: none; color: var(--muted); font-size: 9px; text-transform: uppercase; letter-spacing: 0.03em; cursor: pointer; padding: 0; font-family: inherit; text-align: center; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
      .tx-head-btn:hover { color: var(--text); }
      .tx-head-btn-left { text-align: left; }
      .tx-date { color: var(--muted); font-family: 'IBM Plex Mono', monospace; }
      .tx-desc { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .tx-row-duplicada { background: rgba(193,97,61,0.08); border-radius: 6px; }
      .duplicates-panel { background: rgba(193,97,61,0.08); border: 1px solid var(--warn); border-radius: 14px; padding: 16px 18px; margin-bottom: 18px; }
      .duplicate-group { margin-bottom: 14px; padding-bottom: 12px; border-bottom: 1px dashed var(--line); }
      .duplicate-group:last-child { margin-bottom: 0; padding-bottom: 0; border-bottom: none; }
      .duplicate-group-head { display: flex; align-items: center; gap: 8px; font-size: 13px; margin-bottom: 6px; }
      .ignore-link { margin-left: auto; background: none; border: none; color: var(--muted); text-decoration: underline; font-size: 12px; cursor: pointer; }
      .duplicate-item { display: grid; grid-template-columns: 52px 1fr 90px 24px; align-items: center; gap: 8px; font-size: 12px; padding: 4px 0; }
      .tx-input { background: var(--surface-2); border: 1px solid var(--line); border-radius: 6px; padding: 5px 7px; color: var(--text); font-size: 12px; font-family: inherit; width: 100%; box-sizing: border-box; }
      .tx-input-wrap { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
      .tx-raw-hint { font-size: 10px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding-left: 2px; }
      .tx-valor-input { text-align: right; font-family: 'IBM Plex Mono', monospace; }
      .tx-parcela { color: var(--muted); font-family: 'IBM Plex Mono', monospace; text-align: center; }
      .tx-parcela-edit { display: flex; align-items: center; justify-content: center; gap: 2px; font-family: 'IBM Plex Mono', monospace; color: var(--muted); font-size: 11px; }
      .tx-parcela-input { width: 34px; background: var(--surface-2); border: 1px solid var(--line); border-radius: 4px; padding: 3px 2px; color: var(--text); font-size: 12px; font-family: inherit; text-align: center; }
      .search-input { flex: 1; background: var(--surface); border: 1px solid var(--line); border-radius: 999px; padding: 8px 14px; color: var(--text); font-size: 13px; font-family: inherit; margin-right: 10px; }
      .search-panel { background: var(--surface); border: 1px solid var(--line); border-radius: 14px; padding: 16px 18px; margin-bottom: 18px; }
      .search-results-list { display: grid; gap: 2px; }
      .search-result-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; padding: 7px 4px; border-radius: 6px; border: none; background: none; color: var(--text); font-size: 12px; font-family: inherit; text-align: left; cursor: pointer; width: 100%; }
      .search-result-row:hover { background: var(--surface-2); }
      .tx-valor { font-family: 'IBM Plex Mono', monospace; text-align: right; }
      .tx-valor-mes { font-weight: 600; }
      .groups { display: grid; gap: 14px; margin-bottom: 24px; }
      .group-card { background: var(--surface); border: 1px solid var(--line); border-radius: 14px; padding: 18px; }
      .group-head { display: flex; align-items: center; gap: 8px; margin-bottom: 14px; }
      .group-head .dot { width: 9px; height: 9px; border-radius: 50%; background: var(--group-color); }
      .group-head h2 { font-size: 16px; font-weight: 600; margin: 0; flex: 1; }
      .group-total { font-family: 'IBM Plex Mono', monospace; font-size: 13px; }
      .of { color: var(--muted); font-weight: 400; }
      .cat-list { display: grid; gap: 12px; }
      .cat-row-top { display: flex; justify-content: space-between; align-items: center; font-size: 13px; margin-bottom: 6px; }
      .cat-values { font-family: 'IBM Plex Mono', monospace; display: flex; align-items: center; gap: 4px; }
      .cat-values.over { color: var(--warn); }
      .cat-pct { color: var(--muted); font-size: 11px; }
      .limit-input { width: 60px; background: transparent; border: none; border-bottom: 1px dashed var(--line); color: var(--muted); font-family: 'IBM Plex Mono', monospace; font-size: 12px; padding: 0 2px; }
      .limit-input:focus { outline: none; border-bottom-color: var(--ok); color: var(--text); }
      .cat-bar { height: 6px; border-radius: 3px; background: var(--surface-2); overflow: hidden; }
      .cat-bar-fill { height: 100%; border-radius: 3px; transition: width .3s; }
      .empty { color: var(--muted); font-size: 14px; padding: 20px 0; text-align: center; }
      .app.wide { max-width: 1180px; }
      .mov-ano { display: flex; align-items: center; gap: 10px; }
      .mov-ano strong { font-size: 14px; min-width: 40px; text-align: center; }
      .mov-erro { background: var(--surface-2); border: 1px solid var(--danger); color: var(--danger); border-radius: 10px; padding: 10px 12px; font-size: 13px; margin: 0 0 12px; }
      .mov-meses { display: grid; gap: 10px; }
      .mov-mes { border: 1px solid var(--line); border-radius: 12px; background: var(--surface); overflow: hidden; }
      .mov-mes.atual { border-color: var(--gold); }
      .mov-mes-head { width: 100%; display: flex; align-items: center; gap: 10px; background: var(--surface-2); border: none; padding: 12px 14px; color: var(--text); font-family: inherit; font-size: 14px; font-weight: 600; cursor: pointer; text-align: left; }
      .mov-mes-nome { flex: 1; display: flex; align-items: center; gap: 8px; }
      .mov-mes-nome em { font-style: normal; font-size: 10px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #FFFFFF; background: var(--gold); border-radius: 999px; padding: 2px 8px; }
      .mov-mes-resumo { font-size: 12px; font-weight: 500; color: var(--muted); }
      .mov-mes-corpo { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; padding: 14px; }
      .mov-painel { min-width: 0; display: grid; gap: 6px; align-content: start; }
      .mov-painel-titulo { font-size: 11px; letter-spacing: 0.1em; text-transform: uppercase; font-weight: 700; color: var(--muted); }
      .mov-painel.real .mov-painel-titulo { color: var(--gold); }
      .mov-scroll { overflow-x: auto; padding-bottom: 4px; }
      .mov-grid { display: grid; grid-template-columns: 16px 40px 92px minmax(86px, 1fr) 74px 82px 24px; gap: 4px; align-items: center; min-width: 0; padding: 2px 0; }
      .mov-grid.real { grid-template-columns: 16px 40px 92px minmax(86px, 1fr) 74px 82px 88px; }
      .mov-cabecalho { font-size: 10px; letter-spacing: 0.08em; font-weight: 700; color: var(--muted); border-bottom: 1px solid var(--line); padding-bottom: 6px; }
      .mov-cabecalho .dir, .mov-grid .dir { text-align: right; }
      .mov-abertura { font-size: 12px; color: var(--muted); }
      .mov-abertura-label { display: flex; align-items: center; gap: 8px; }
      .mov-link { background: none; border: none; padding: 0; color: var(--gold); font-size: 11px; font-family: inherit; cursor: pointer; text-decoration: underline; }
      .mov-linha { border-bottom: 1px dashed var(--line); padding: 4px 0; }
      .mov-linha.travada { background: var(--surface-2); }
      .mov-linha.paga { background: color-mix(in srgb, var(--ok) 18%, var(--surface)); }
      .mov-linha.paga .mov-input:disabled { background: transparent; }
      .mov-linha.paga .mov-saldo { color: var(--ok); }
      .mov-mover { display: flex; flex-direction: column; align-items: center; }
      .mov-mover button { background: none; border: none; padding: 0; height: 13px; color: var(--muted); cursor: pointer; display: inline-flex; align-items: center; }
      .mov-mover button:hover:not(:disabled) { color: var(--gold); }
      .mov-mover button:disabled { opacity: 0.25; cursor: default; }
      .mov-mes-corpo.so-real { grid-template-columns: minmax(0, 620px); }
      .mov-input { width: 100%; min-width: 0; box-sizing: border-box; background: var(--surface); border: 1px solid var(--line); border-radius: 6px; padding: 4px 4px; color: var(--text); font-size: 11.5px; font-family: inherit; }
      .mov-input:focus { outline: none; border-color: var(--gold); }
      .mov-input:disabled { background: transparent; border-color: transparent; color: var(--text); opacity: 1; -webkit-text-fill-color: var(--text); appearance: none; -webkit-appearance: none; }
      .mov-num { font-family: 'IBM Plex Mono', monospace; }
      .mov-saldo { text-align: right; font-size: 11.5px; white-space: nowrap; font-weight: 600; }
      .mov-saldo.neg { color: var(--danger); }
      .mov-acoes { display: flex; align-items: center; gap: 2px; justify-content: flex-end; }
      .mov-cab-acoes { text-align: right; font-size: 9px; white-space: nowrap; }
      .mov-ic { width: 26px; height: 26px; display: inline-flex; align-items: center; justify-content: center; background: var(--surface); border: 1px solid var(--line); border-radius: 8px; color: var(--muted); cursor: pointer; padding: 0; flex: none; }
      .mov-ic:hover { border-color: var(--gold); color: var(--gold); }
      .mov-ic.ativo { background: var(--gold); border-color: var(--gold); color: #FFFFFF; }
      .mov-ic.pag.ativo { background: var(--ok); border-color: var(--ok); }
      .mov-ic.mov-x { border-color: transparent; background: none; width: 22px; }
      .mov-ic.mov-x:hover { color: var(--danger); }
      .mov-ic.vazio { border: none; background: none; width: 22px; cursor: default; }
      .mov-add { justify-self: start; display: inline-flex; align-items: center; gap: 4px; background: none; border: 1px dashed var(--line); border-radius: 999px; padding: 5px 12px; color: var(--muted); font-size: 11px; font-family: inherit; cursor: pointer; }
      .mov-add:hover { color: var(--gold); border-color: var(--gold); }
      .mov-hidden .mov-num { filter: blur(6px); }
      .mov-hidden .mov-num:focus { filter: none; }
      @media (max-width: 1100px) {
        .mov-mes-corpo { grid-template-columns: 1fr; }
        .mov-mes-resumo { display: none; }
      }
      .ledger-list { display: grid; }
      .ledger-row { display: grid; grid-template-columns: 40px 1fr auto; align-items: center; gap: 8px; padding: 10px 0; border-bottom: 1px dashed var(--line); font-size: 13px; }
      .ledger-date { color: var(--muted); font-family: 'IBM Plex Mono', monospace; }
      .ledger-cat-select { background: var(--surface-2); border: 1px solid var(--line); border-radius: 6px; padding: 4px 6px; color: var(--muted); font-size: 11px; font-family: inherit; max-width: 120px; }
      .ledger-amount { font-family: 'IBM Plex Mono', monospace; font-weight: 600; }
      .ledger-remove { background: none; border: none; color: var(--muted); cursor: pointer; display: flex; }
      .ledger-remove:hover { color: var(--warn); }
      .modal-backdrop { position: fixed; inset: 0; background: rgba(0,0,0,0.6); display: flex; align-items: center; justify-content: center; padding: 20px; z-index: 50; }
      .modal { background: var(--surface); border: 1px solid var(--line); border-radius: 14px; padding: 22px; width: 100%; max-width: 380px; display: grid; gap: 14px; max-height: 85vh; overflow-y: auto; }
      .modal-head { display: flex; justify-content: space-between; align-items: center; }
      .modal-head h3 { margin: 0; font-size: 18px; }
      .modal-head button { background: none; border: none; color: var(--muted); cursor: pointer; }
      .modal-hint { font-size: 12px; color: var(--muted); margin: 0; }
      .import-mode-toggle { display: flex; flex-direction: column; gap: 6px; font-size: 12px; color: var(--text); background: var(--surface-2); border-radius: 8px; padding: 8px 10px; }
      .import-errors { max-height: 140px; overflow-y: auto; background: rgba(193,97,61,0.08); border: 1px solid var(--warn); border-radius: 8px; padding: 8px; }
      .import-error-row { font-size: 11px; color: var(--warn); padding: 2px 0; }
      .modal label { display: grid; gap: 6px; font-size: 12px; color: var(--muted); }
      .modal input, .modal select { background: var(--surface-2); border: 1px solid var(--line); border-radius: 8px; padding: 9px 10px; color: var(--text); font-size: 14px; font-family: inherit; }
      .submit-btn { background: var(--gold); color: #FFFFFF; border: none; border-radius: 999px; padding: 10px; font-weight: 600; cursor: pointer; margin-top: 4px; box-shadow: var(--shadow); }
      .rules-list { display: grid; gap: 6px; max-height: 160px; overflow-y: auto; }
      .rule-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; padding: 4px 0; border-bottom: 1px dashed var(--line); }
    `}</style>
  );
}
