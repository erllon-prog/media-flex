(() => {
  "use strict";

  const VERSAO = 10;

  // ---------------------------------------------------------------- núcleo comum (login, amigos, usuários, avisos)
  const nucleo = Nucleo.iniciar({
    app: "media-flex",
    nome: "Média Flex",
    url: "https://erllon-prog.github.io/media-flex/",
    icone: "icon-192.png",
    versao: VERSAO,
    descricao: "para medir o consumo do carro e saber se etanol, gasolina ou misto compensa",
    privacidade: "Pronto, só você vê os seus abastecimentos.",
    textoPrimeiraVez: "Primeira vez? É só entrar com o Google. Se você já usa o app Contas, é o mesmo login.",
    amigosTexto: "Seus amigos são os mesmos do app <b>Contas</b>. No Média Flex cada um vê só os próprios abastecimentos.",
    novidades: {
      id: "media-flex-10",
      titulo: "Manutenção do carro",
      itens: [
        "Novo cartão <b>Manutenção</b>: acompanhe óleo, filtros, freios e pneus. O app avisa quando o <b>KM ou o prazo</b> estiver chegando.",
        "Registre cada serviço com data, KM, valor e oficina, e veja quanto gastou nos últimos 12 meses."
      ],
      dica: "Toque em Manutenção → Usar itens sugeridos para começar."
    },
    novidadesAlvo: ".content",
    aoEntrar() { carregar(); },
    aoSair() { entries = []; cfg = { fator: 1, kmTroca: null }; fillRodas(); loaded = false; itens = []; servicos = []; manutLoaded = false; manutErro = null; resetForm(); msg(); resetServ(); resetItem(); render(); },
    aoVoltar() { carregar(); }
  });
  const sb = nucleo.sb;
  const CFG = window.COMUM_CONFIG;
  const $ = nucleo.$;

  // ---------------------------------------------------------------- estado
  const NOMES = { etanol: "Etanol", gasolina: "Gasolina", misto: "Misto", mistura: "Tanque misturado" };
  let cfg = { fator: 1, kmTroca: null }, entries = [], loaded = false, editingId = null, comb = "etanol", periodo = 0, warnedKm = null, pendingDel = null, pendingTimer = null;

  // ---------------------------------------------------------------- formatação
  const fN = (n, d = 1) => n == null || !isFinite(n) ? "—" : n.toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });
  const fKm = (n) => n == null ? "—" : Math.round(n).toLocaleString("pt-BR");
  const fR = (n, d = 2) => n == null || !isFinite(n) ? "—" : "R$ " + n.toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });
  const fData = (s) => { if (!s) return ""; const [y, m, d] = s.split("-"); return `${d}/${m}/${y.slice(2)}`; };
  const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  function dec(v) {
    if (v == null) return null;
    if (typeof v === "number") return isFinite(v) && v > 0 ? v : null;
    let s = String(v).trim().replace(/[^\d,.]/g, ""); if (!s) return null;
    if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
    else { const p = s.split("."); if (p.length > 2) s = p.join(""); }
    const n = parseFloat(s); return isFinite(n) && n > 0 ? n : null;
  }
  const kmParse = (v) => { const s = String(v ?? "").split(/[,]/)[0].replace(/\D/g, ""); const n = parseInt(s, 10); return n > 0 ? n : null; };
  const toField = (n, d) => n == null ? "" : n.toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: false });

  // ---------------------------------------------------------------- cálculo
  // Média entre dois tanques cheios: km rodados / litros colocados até encher de novo.
  // O trecho leva o combustível que estava no tanque (o do tanque cheio anterior).
  // Ajuste do odômetro (pneu trocado): km reais entre dois KMs do painel. Só o trecho depois de cfg.kmTroca leva o fator.
  function kmReais(a, b) {
    const f = cfg.fator, k = cfg.kmTroca;
    if (!f || f === 1) return b - a;
    if (k == null) return (b - a) * f;
    const pre = Math.max(0, Math.min(b, k) - a);
    return pre + (b - a - pre) * f;
  }
  function calc(list) {
    const s = [...list].sort((a, b) => a.km - b.km); const segs = [], byId = {};
    let base = null, prevBaseComb = null, acc = 0, mixed = false;
    for (const e of s) {
      if (!base) { if (e.cheio) base = e; continue; }
      acc += e.litros || 0;
      if (!e.cheio && e.comb !== base.comb) mixed = true;
      if (e.cheio) {
        const dist = kmReais(base.km, e.km);
        if (dist > 0 && acc > 0) {
          const kml = dist / acc, preco = base.precoLitro || null;
          const seg = { endId: e.id, kmIni: base.km, kmFim: e.km, painel: e.km - base.km, dist, litros: acc, kml, comb: base.comb === "misto" ? "misto" : (mixed ? "mistura" : base.comb), preco, custoKm: preco ? preco / kml : null,
            transicao: !!(prevBaseComb && prevBaseComb !== base.comb), data: e.data };
          segs.push(seg); byId[e.id] = seg;
        }
        prevBaseComb = base.comb; base = e; acc = 0; mixed = false;
      }
    }
    return { segs, byId, sorted: s };
  }
  function inPeriod(dataStr) {
    if (!periodo) return true; const lim = new Date(); lim.setDate(lim.getDate() - periodo);
    return new Date(dataStr + "T12:00:00") >= lim;
  }
  function stats(segs, fuel) {
    const all = segs.filter((x) => x.comb === fuel); if (!all.length) return null;
    const clean = all.filter((x) => !x.transicao); const use = clean.length >= 2 ? clean : all;
    const dist = use.reduce((a, x) => a + x.dist, 0), lit = use.reduce((a, x) => a + x.litros, 0);
    const wc = use.filter((x) => x.preco);
    const custo = wc.length ? wc.reduce((a, x) => a + x.litros * x.preco, 0) / wc.reduce((a, x) => a + x.dist, 0) : null;
    return { kml: dist / lit, custoHist: custo, n: use.length, dist };
  }
  function ultimoPreco(sorted, fuel) {
    for (let i = sorted.length - 1; i >= 0; i--) { const e = sorted[i]; if (e.comb === fuel && e.precoLitro) return { p: e.precoLitro, data: e.data }; }
    return null;
  }

  // ---------------------------------------------------------------- tela
  function render() {
    const { segs, byId, sorted } = calc(entries);
    const last = sorted[sorted.length - 1];
    $("#ultimoKm").textContent = last ? `${fKm(last.km)} km` : "";
    renderPlacar(segs.filter((s) => inPeriod(s.data)), sorted);
    renderLista(sorted, byId);
    renderExplica(segs);
    renderManut();
  }
  function renderPlacar(segs, sorted) {
    const el = $("#placar");
    if (!loaded) { el.innerHTML = `<p class="muted small" style="margin:0">Carregando seus abastecimentos…</p>`; return; }
    if (!sorted.length) {
      el.innerHTML = `<div class="mf-empty"><p>Aqui aparece qual combustível sai mais barato <b>no seu carro</b>, em R$ por km rodado.</p>
        <ol><li>No posto, encha o tanque e tire a foto do painel e da nota.</li>
        <li>No próximo abastecimento, repita. A primeira média aparece.</li>
        <li>Abasteça gasolina algumas vezes para o app comparar com o etanol.</li></ol></div>`;
      return;
    }
    const sE = stats(segs, "etanol"), sG = stats(segs, "gasolina"), sM = stats(segs, "misto");
    const pE = ultimoPreco(sorted, "etanol"), pG = ultimoPreco(sorted, "gasolina"), pM = ultimoPreco(sorted, "misto");
    const custo = (s, p) => s && p ? p.p / s.kml : (s ? s.custoHist : null);
    const cE = custo(sE, pE), cG = custo(sG, pG), cM = custo(sM, pM);
    const temMisto = true; // o Misto sempre aparece, mesmo antes da primeira medição
    $("#t-placar").textContent = temMisto ? "Etanol x Gasolina x Misto" : "Etanol x Gasolina";
    const cands = [["etanol", cE], ["gasolina", cG], ["misto", cM]].filter((x) => x[1] != null).sort((a, b) => a[1] - b[1]);
    const win = cands.length >= 2 ? cands[0][0] : null;
    const card = (fuel, s, p, c) => {
      const cls = { etanol: "eth", gasolina: "gas", misto: "mis" }[fuel];
      if (!s) return `<div class="mf-fuel ${cls} empty"><span class="name">${NOMES[fuel]}</span><span class="big">—</span>
        <span class="line">${sorted.some((e) => e.comb === fuel && e.cheio) ? "Falta o próximo tanque cheio para medir." : "Sem medição ainda."}</span>${p ? `<span class="line">Último preço <b>${fR(p.p)}</b></span>` : ""}</div>`;
      return `<div class="mf-fuel ${cls}">${win === fuel ? '<span class="badge-win">compensa</span>' : ""}<span class="name">${NOMES[fuel]}</span>
        <span class="big">${fN(s.kml, 1)}<small>km/L</small></span>
        <span class="line"><b>${c != null ? fR(c, 2) : "—"}</b> por km${p ? ` · ${fR(p.p)}/L` : ""}</span></div>`;
    };
    let v = "", vdet = "";
    const pct = (a, b) => { const x = (a / b - 1) * 100; return `${x >= 0 ? "+" : "−"}${fN(Math.abs(x), 0)}%`; };
    let vm = "";
    if (sM && (sE || sG)) {
      const vs = [sE && `<b>${pct(sM.kml, sE.kml)}</b> que o etanol`, sG && `<b>${pct(sM.kml, sG.kml)}</b> que a gasolina`].filter(Boolean).join(" e ");
      const puros = [cE, cG].filter((x) => x != null), melhor = puros.length ? Math.min(...puros) : null;
      const dc = melhor != null && cM != null ? (cM / melhor - 1) * 100 : null;
      vm = `<span>O misto rende ${vs} em km/L.</span>${dc != null ? `<span>Em R$/km ele sai <b>${fN(Math.abs(dc), 0)}% ${dc <= 0 ? "mais barato" : "mais caro"}</b> que o melhor combustível puro.</span>` : ""}`;
    }
    const titulo = win ? `Abasteça ${NOMES[win].toLowerCase()}` : "";
    if (sE && sG) {
      const be = sE.kml / sG.kml; const r = pE && pG ? pE.p / pG.p : null;
      const pos = (x) => Math.max(2, Math.min(98, (x - 0.5) / 0.5 * 100));
      v = `<div class="mf-verdict"><strong>${titulo}</strong>
        <span>O etanol compensa enquanto custar até <b>${fN(be * 100, 0)}%</b> do preço da gasolina.${r != null ? ` Hoje está em <b>${fN(r * 100, 0)}%</b>.` : ""}</span></div>`;
      vdet = `${vm ? `<div class="mf-verdict" style="border:0;padding:0">${vm}</div>` : ""}
        ${r != null ? `<div class="mf-meter" style="--be:${pos(be)}%" role="img" aria-label="Relação de preço ${fN(r * 100, 0)}% contra equilíbrio ${fN(be * 100, 0)}%"><i style="left:${pos(r)}%"></i><em style="left:${pos(r)}%">hoje ${fN(r * 100, 0)}%</em></div>` : ""}`;
    } else if (win) {
      v = `<div class="mf-verdict"><strong>${titulo}</strong></div>`; vdet = vm ? `<div class="mf-verdict" style="border:0;padding:0">${vm}</div>` : "";
    } else {
      const falta = !sE ? "etanol" : !sG ? "gasolina" : "misto";
      v = `<div class="mf-verdict"><span class="muted">${sE || sG || sM ? `Para comparar, faça pelo menos dois abastecimentos seguidos de ${falta} com tanque cheio.` : "A primeira média aparece no segundo abastecimento com tanque cheio."}</span></div>`;
    }
    const kmRod = segs.reduce((a, x) => a + x.dist, 0);
    const gasto = sorted.filter((e) => inPeriod(e.data)).reduce((a, e) => a + (e.total || 0), 0);
    const painelKm = segs.reduce((x, s) => x + s.painel, 0);
    const resumo = `${periodo ? `Últimos ${periodo / 30} meses` : "Todo o histórico"}: <b>${fKm(kmRod)} km</b> rodados · <b>${fR(gasto)}</b> abastecidos.${cfg.fator !== 1 ? `<br>O painel marcou ${fKm(painelKm)} km; o app multiplicou por ${fN(cfg.fator, 3)} (pneu trocado). <button type="button" class="link" data-rodas>Como funciona</button>` : ""}`;
    el.innerHTML = `<div style="display:grid;gap:12px"><div class="mf-duel">${card("etanol", sE, pE, cE)}${card("gasolina", sG, pG, cG)}${temMisto ? card("misto", sM, pM, cM) : ""}</div>${v}
      <details class="mf-mais"><summary>Mais detalhes</summary><div class="mf-mais-c">${vdet}${segs.length ? chart(segs.slice(-14)) : ""}
      <p class="small muted mf-resumo">${resumo}</p></div></details></div>`;
  }
  function chart(segs) {
    const W = 340, H = 150, L = 26, B = 22, T = 16, max = Math.max(5, Math.ceil(Math.max(...segs.map((s) => s.kml)) / 5) * 5);
    const y = (v) => T + (H - T - B) * (1 - v / max), n = segs.length, bw = (W - L - 6) / n;
    const col = { etanol: "var(--eth)", gasolina: "var(--gas)", misto: "var(--mis)", mistura: "var(--mix)" };
    let g = "";
    for (let t = 0; t <= max; t += 5) g += `<line x1="${L}" x2="${W - 4}" y1="${y(t)}" y2="${y(t)}" stroke="var(--border)" stroke-width="1"/><text x="${L - 5}" y="${y(t) + 4}" text-anchor="end" font-size="10" fill="var(--muted)">${t}</text>`;
    let b = "";
    segs.forEach((s, i) => {
      const x = L + 4 + i * bw, w = Math.max(4, bw - 5), top = y(s.kml);
      b += `<rect x="${x}" y="${top}" width="${w}" height="${y(0) - top}" rx="2" fill="${col[s.comb]}" opacity="${s.transicao ? 0.55 : 1}"><title>${fData(s.data)} · ${fN(s.kml, 1)} km/L</title></rect>`;
      if (n <= 10) b += `<text x="${x + w / 2}" y="${top - 4}" text-anchor="middle" font-size="10" font-weight="700" fill="var(--text)">${fN(s.kml, 1)}</text>`;
      if (i === 0 || i === n - 1) b += `<text x="${x + w / 2}" y="${H - 6}" text-anchor="middle" font-size="10" fill="var(--muted)">${fData(s.data)}</text>`;
    });
    return `<div class="mf-chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="km por litro de cada trecho">${g}${b}</svg></div>
      <div class="mf-legend"><span style="--c:var(--eth)">Etanol</span><span style="--c:var(--gas)">Gasolina</span>${segs.some((s) => s.comb === "misto") ? '<span style="--c:var(--mis)">Misto</span>' : ""}${segs.some((s) => s.comb === "mistura") ? '<span style="--c:var(--mix)">Tanque misturado</span>' : ""}<span>km/L por trecho · claro = logo após trocar de combustível</span></div>`;
  }
  function renderLista(sorted, byId) {
    const el = $("#lista");
    $("#histCount").textContent = sorted.length ? `${sorted.length} ${sorted.length === 1 ? "registro" : "registros"}` : "";
    if (!loaded) { el.innerHTML = ""; return; }
    if (!sorted.length) { el.innerHTML = `<p class="small muted" style="margin:0">Seus abastecimentos aparecem aqui, do mais recente para o mais antigo.</p>`; return; }
    el.innerHTML = [...sorted].reverse().map((e) => {
      const s = byId[e.id];
      const corr = s && Math.round(s.dist) !== s.painel;
      const sub = s ? `${fKm(s.dist)} km${s.custoKm ? ` · ${fR(s.custoKm, 2)}/km` : ""}` : (e.cheio ? "ponto de partida" : "soma no próximo");
      return `<details class="mf-row"${pendingDel === e.id ? " open" : ""}>
        <summary><span class="l"><b>${fData(e.data)}</b><span class="badge comb ${e.comb}">${NOMES[e.comb]}</span>${e.cheio ? "" : '<span class="small muted">parcial</span>'}<span class="sub">${sub}</span></span>
          <span class="kml">${s ? `${fN(s.kml, 1)}<small> km/L</small>` : ""}</span></summary>
        <div class="mf-det">
          <span>${fKm(e.km)} km no painel · ${fN(e.litros, 2)} L · ${fR(e.precoLitro)}/L${e.total ? ` · ${fR(e.total)}` : ""}</span>
          ${corr ? `<span>Trecho: ${fKm(s.painel)} km no painel = ${fKm(s.dist)} km reais (× ${fN(cfg.fator, 3)})</span>` : ""}
          <div class="ops"><button type="button" class="link" data-edit="${e.id}">Editar</button><button type="button" class="link danger" data-del="${e.id}">${pendingDel === e.id ? "Toque de novo para excluir" : "Excluir"}</button></div>
        </div>
      </details>`;
    }).join("");
  }

  // ---------------------------------------------------------------- dados (Supabase)
  const fromRow = (r) => ({ id: r.id, data: r.data, km: Number(r.km), litros: Number(r.litros), total: r.total == null ? null : Number(r.total),
    precoLitro: r.preco_litro == null ? null : Number(r.preco_litro), comb: r.comb, cheio: !!r.cheio });
  function erroTexto(acao, error) {
    const m = String(error?.message || "");
    if (/fetch|network|load failed|offline/i.test(m)) return `Não consegui ${acao}: sem conexão com o servidor. Tente de novo em instantes.`;
    if (error?.code === "42501") return `Não consegui ${acao}: o servidor recusou o acesso à tabela (permissão). Avise o administrador do app.`;
    if (/jwt|token|auth/i.test(m)) return `Não consegui ${acao}: sua sessão expirou. Toque em ⋯ → Sair e entre de novo.`;
    return `Não consegui ${acao}. Erro do servidor: ${m || error?.code || "desconhecido"}`;
  }
  async function carregar() {
    if (!nucleo.user) return;
    const [{ data, error }, c] = await Promise.all([
      sb.from("abastecimentos").select("id,data,km,litros,total,preco_litro,comb,cheio").order("km", { ascending: true }),
      sb.from("media_config").select("fator,km_troca").maybeSingle()
    ]);
    loaded = true; carregarManut();
    if (!c.error && c.data) cfg = { fator: Number(c.data.fator) || 1, kmTroca: c.data.km_troca == null ? null : Number(c.data.km_troca) };
    fillRodas();
    if (error) { msg(erroTexto("carregar o histórico", error), "bad"); render(); return; }
    entries = data.map(fromRow); render();
  }

  // ---------------------------------------------------------------- rodas trocadas (fator do odômetro)
  function rodasMsg(text, kind) { const m = $("#rodasMsg"); if (!text) { m.hidden = true; return; } m.textContent = text; m.className = "mf-msg " + kind; m.hidden = false; }
  function renderExplica(segs) {
    const el = $("#r-explica"); if (!el) return;
    if (cfg.fator === 1 || !segs.length) { el.hidden = true; el.innerHTML = ""; return; }
    const f = cfg.fator, painel = segs.reduce((a, x) => a + x.painel, 0), real = segs.reduce((a, x) => a + x.dist, 0), lit = segs.reduce((a, x) => a + x.litros, 0);
    const wc = segs.filter((x) => x.preco), gasto = wc.reduce((a, x) => a + x.litros * x.preco, 0);
    const cP = wc.length ? gasto / wc.reduce((a, x) => a + x.painel, 0) : null, cR = wc.length ? gasto / wc.reduce((a, x) => a + x.dist, 0) : null;
    const last = segs[segs.length - 1], pct = (f - 1) * 100;
    const desde = cfg.kmTroca != null ? `, só para os km depois de <b>${fKm(cfg.kmTroca)}</b> no painel` : ", em todo o histórico";
    el.hidden = false;
    el.innerHTML = `<h3>Como a correção funciona</h3>
      <ol class="mf-passos">
        <li><b>Pneu maior dá voltas mais compridas.</b> O painel conta voltas da roda, então marca menos km do que você realmente andou.</li>
        <li><b>Seu fator é ${fN(f, 3)}.</b> A cada 100 km no painel você rodou ${fN(100 * f, 1)} km de verdade (${fN(pct, 1)}% a mais).</li>
        <li><b>Só a conta muda, não os seus registros.</b> Os KM e os litros que você digitou continuam iguais. O app multiplica a distância de cada trecho pelo fator${desde}. Os litros não mudam, então o km/L sobe e o R$/km cai.</li>
      </ol>
      <div class="mf-ex">
        <span class="t">Exemplo, seu último trecho: do KM ${fKm(last.kmIni)} ao KM ${fKm(last.kmFim)}</span>
        <div class="mf-bar-row"><span>Painel</span><i class="mf-bar p" style="width:${(100 / f).toFixed(1)}%"></i><b>${fKm(last.painel)} km</b></div>
        <div class="mf-bar-row"><span>Real</span><i class="mf-bar r" style="width:100%"></i><b>${fN(last.dist, 1)} km</b></div>
        <span>${fN(last.dist, 1)} km ÷ ${fN(last.litros, 1)} L = <b>${fN(last.kml, 2)} km/L</b> <span class="muted">(pelo painel dava ${fN(last.painel / last.litros, 2)})</span></span>
      </div>
      <table class="mf-antes" aria-label="Antes e depois da correção">
        <thead><tr><th>Todos os ${segs.length} ${segs.length === 1 ? "trecho" : "trechos"}</th><th>Pelo painel</th><th>Corrigido</th></tr></thead>
        <tbody>
          <tr><td>Distância</td><td>${fKm(painel)} km</td><td class="novo">${fKm(real)} km</td></tr>
          <tr><td>Média</td><td>${fN(painel / lit, 2)} km/L</td><td class="novo">${fN(real / lit, 2)} km/L</td></tr>
          ${cP != null ? `<tr><td>Custo</td><td>${fR(cP)}/km</td><td class="novo">${fR(cR)}/km</td></tr>` : ""}
        </tbody>
      </table>`;
  }
  $("#placar").addEventListener("click", (ev) => {
    if (!ev.target.closest("[data-rodas]")) return;
    const d = $("#rodas"); d.open = true; d.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  function fillRodas() {
    const on = cfg.fator !== 1;
    $("#r-on").checked = on; $("#r-campos").hidden = !on;
    $("#r-fator").value = on ? toField(cfg.fator, 3) : ""; $("#r-km").value = cfg.kmTroca == null ? "" : String(cfg.kmTroca);
    $("#rodasRes").textContent = on ? `fator ${fN(cfg.fator, 3)}${cfg.kmTroca != null ? " desde " + fKm(cfg.kmTroca) + " km" : ""}` : "desligado";
  }
  $("#r-on").onchange = () => { $("#r-campos").hidden = !$("#r-on").checked; rodasMsg(); };
  $("#r-calc").onclick = () => {
    const trip = dec($("#r-trip").value), real = dec($("#r-real").value);
    if (!trip || !real) return rodasMsg("Preencha o KM do TRIP do painel e os KM reais do Maps/GPS.", "bad");
    const f = real / trip;
    if (f < 0.8 || f > 1.3) return rodasMsg(`Deu ${fN(f, 3)}, fora do normal. Confira os dois números.`, "bad");
    $("#r-fator").value = toField(+f.toFixed(3), 3);
    rodasMsg(`Fator ${fN(f, 3)}. Toque em Salvar ajuste para aplicar.${trip < 10 ? " Trajeto curto: o erro é maior; confirme depois com um trecho mais longo." : ""}`, "warn");
  };
  $("#r-salvar").onclick = async () => {
    if (!nucleo.user) return rodasMsg("Entre com sua conta para salvar.", "bad");
    let fator = 1, kmTroca = null;
    if ($("#r-on").checked) {
      fator = dec($("#r-fator").value);
      if (!fator || fator < 0.8 || fator > 1.3) return rodasMsg("Informe o fator entre 0,8 e 1,3 (ex.: 1,050).", "bad");
      fator = +fator.toFixed(4);
      const k = $("#r-km").value.trim(); if (k) { kmTroca = kmParse(k); if (kmTroca == null) return rodasMsg("KM da troca inválido.", "bad"); }
    }
    const btn = $("#r-salvar"); btn.disabled = true;
    const { data: u } = await sb.auth.getUser();
    const { error } = await sb.from("media_config").upsert({ user_id: u?.user?.id, fator, km_troca: kmTroca, atualizado_em: new Date().toISOString() }, { onConflict: "user_id" });
    btn.disabled = false;
    if (error) return rodasMsg(erroTexto("salvar o ajuste", error), "bad");
    cfg = { fator, kmTroca }; fillRodas(); rodasMsg(); render(); nucleo.toast(fator === 1 ? "Ajuste desligado." : "Ajuste salvo. A média foi recalculada.");
  };

  // ---------------------------------------------------------------- formulário
  function setComb(c) {
    comb = c;
    for (const [id, v] of [["#b-etanol", "etanol"], ["#b-gasolina", "gasolina"], ["#b-misto", "misto"]]) {
      $(id).setAttribute("aria-pressed", c === v); $(id).classList.toggle("active", c === v);
    }
    $("#dicaMisto").hidden = c !== "misto";
  }
  function msg(text, kind) { const m = $("#formMsg"); if (!text) { m.hidden = true; return; } m.textContent = text; m.className = "mf-msg " + kind; m.hidden = false; }
  function resetForm() {
    editingId = null; warnedKm = null;
    ["km", "litros", "total", "preco"].forEach((k) => { const i = $("#f-" + k); i.value = ""; i.classList.remove("filled"); });
    $("#f-data").value = hoje(); $("#f-cheio").checked = true; setComb("etanol");
    $("#cancelar").hidden = true; $("#salvar").textContent = "Salvar abastecimento";
    ["painel", "nota"].forEach((t) => resetTile(t));
  }
  function fill(id, val) { const i = $("#f-" + id); i.value = val; i.classList.add("filled"); }
  document.querySelectorAll(".mf-fields input").forEach((i) => i.addEventListener("input", () => i.classList.remove("filled")));
  $("#b-etanol").onclick = () => setComb("etanol");
  $("#b-gasolina").onclick = () => setComb("gasolina");
  $("#b-misto").onclick = () => setComb("misto");
  $("#cancelar").onclick = () => { resetForm(); msg(); $("#novo-det").open = false; };
  function completarValores() {
    const l = dec($("#f-litros").value), t = dec($("#f-total").value), p = dec($("#f-preco").value);
    if (l && t && !p) fill("preco", toField(t / l, 2));
    else if (p && t && !l) fill("litros", toField(t / p, 3));
    else if (l && p && !t) fill("total", toField(l * p, 2));
  }
  ["litros", "total", "preco"].forEach((k) => $("#f-" + k).addEventListener("change", completarValores));

  $("#salvar").onclick = async () => {
    if (!nucleo.user) return msg("Entre com sua conta para salvar.", "bad");
    const km = kmParse($("#f-km").value); const litros = dec($("#f-litros").value); let total = dec($("#f-total").value), preco = dec($("#f-preco").value);
    if (!km) return msg("Informe o KM do painel.", "bad");
    if (!litros) return msg("Informe os litros abastecidos.", "bad");
    if (!preco && total) preco = total / litros; if (!total && preco) total = preco * litros;
    const others = entries.filter((e) => e.id !== editingId);
    if (others.some((e) => e.km === km)) return msg(`Já existe um abastecimento com ${fKm(km)} km.`, "bad");
    if (!editingId) {
      const last = others.reduce((a, e) => Math.max(a, e.km), 0);
      if (last && km < last) return msg(`O KM precisa ser maior que o último registrado (${fKm(last)} km). Confira a foto do painel.`, "bad");
      if (last && km - last > 1500 && warnedKm !== km) { warnedKm = km; return msg(`São ${fKm(km - last)} km desde o último registro. Se estiver certo, toque em Salvar de novo.`, "warn"); }
      if (last && (km - last) / litros < 3 && warnedKm !== km) { warnedKm = km; return msg(`Isso daria ${fN((km - last) / litros, 1)} km/L. Confira KM e litros; se estiver certo, toque em Salvar de novo.`, "warn"); }
    }
    const row = { data: $("#f-data").value || hoje(), km, litros: +litros.toFixed(3), total: total ? +total.toFixed(2) : null, preco_litro: preco ? +preco.toFixed(3) : null,
      comb, cheio: $("#f-cheio").checked, atualizado_em: new Date().toISOString() };
    const btn = $("#salvar"); btn.disabled = true; const eraEdicao = !!editingId;
    const q = eraEdicao ? sb.from("abastecimentos").update(row).eq("id", editingId) : sb.from("abastecimentos").insert(row);
    const { error } = await q; btn.disabled = false;
    if (error) { msg(error.code === "23505" ? `Já existe um abastecimento com ${fKm(km)} km.` : erroTexto("salvar", error), "bad"); return; }
    resetForm(); msg(); $("#novo-det").open = false; nucleo.toast(eraEdicao ? "Abastecimento alterado." : "Abastecimento salvo."); carregar();
  };

  $("#lista").addEventListener("click", async (ev) => {
    const ed = ev.target.closest("[data-edit]"), dl = ev.target.closest("[data-del]");
    if (ed) {
      const e = entries.find((x) => x.id === ed.dataset.edit); if (!e) return; resetForm(); editingId = e.id;
      $("#f-km").value = e.km; $("#f-litros").value = toField(e.litros, 3); $("#f-total").value = toField(e.total, 2); $("#f-preco").value = toField(e.precoLitro, 3);
      $("#f-data").value = e.data; $("#f-cheio").checked = !!e.cheio; setComb(e.comb); $("#cancelar").hidden = false; $("#salvar").textContent = "Salvar alteração";
      msg(`Editando o abastecimento de ${fData(e.data)}.`, "warn"); $("#novo-det").open = true; $("#novo").scrollIntoView({ behavior: "smooth", block: "start" });
    }
    if (dl) {
      const id = dl.dataset.del;
      if (pendingDel !== id) { pendingDel = id; clearTimeout(pendingTimer); pendingTimer = setTimeout(() => { pendingDel = null; render(); }, 4000); render(); return; }
      pendingDel = null; clearTimeout(pendingTimer);
      const { error } = await sb.from("abastecimentos").delete().eq("id", id);
      if (error) return msg(erroTexto("excluir", error), "bad");
      if (editingId === id) resetForm();
      nucleo.toast("Abastecimento excluído."); carregar();
    }
  });
  document.querySelectorAll(".mf-periodo button").forEach((b) => b.onclick = () => {
    periodo = +b.dataset.p;
    document.querySelectorAll(".mf-periodo button").forEach((x) => x.classList.toggle("active", x === b));
    render();
  });

  // ---------------------------------------------------------------- fotos
  const tileHTML = {};
  ["painel", "nota"].forEach((t) => tileHTML[t] = $("#tile-" + t).innerHTML);
  function resetTile(t) { const el = $("#tile-" + t); el.innerHTML = tileHTML[t]; el.classList.remove("has"); bindInput($("#in-" + t), t); }
  function tileState(t, url, text, kind) {
    const el = $("#tile-" + t);
    const input = el.querySelector("input"); el.classList.add("has");
    el.innerHTML = ""; if (url) { const img = document.createElement("img"); img.src = url; img.alt = ""; el.appendChild(img); }
    const b = document.createElement("b"); b.textContent = t === "painel" ? "Painel" : "Nota"; el.appendChild(b);
    const s = document.createElement("span"); s.className = "state " + (kind || ""); s.textContent = text; el.appendChild(s);
    if (kind !== "busy") { const again = document.createElement("span"); again.textContent = "toque para refazer"; el.appendChild(again); }
    el.appendChild(input);
  }
  // Reduz a foto no próprio celular antes de enviar (foto do iPhone tem 3–8 MB; enviada inteira, a conexão cai).
  // Usa <img> + canvas, que no Safari já respeita a rotação da foto. Nunca envia o arquivo original.
  function carregarImg(file) {
    return new Promise((res, rej) => {
      const u = URL.createObjectURL(file), img = new Image();
      img.onload = () => res({ img, u }); img.onerror = () => { URL.revokeObjectURL(u); rej(new Error("formato de foto não suportado")); }; img.src = u;
    });
  }
  async function prep(file) {
    const toB64 = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1]); r.onerror = () => rej(new Error("falha ao ler a foto")); r.readAsDataURL(blob); });
    const { img, u } = await carregarImg(file);
    try {
      const w = img.naturalWidth, h = img.naturalHeight; if (!w || !h) throw new Error("foto vazia");
      for (const [lado, q] of [[1280, .8], [1024, .7], [800, .6]]) {
        const sc = Math.min(1, lado / Math.max(w, h)), c = document.createElement("canvas");
        c.width = Math.round(w * sc); c.height = Math.round(h * sc);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", q));
        c.width = c.height = 0; // libera memória no iPhone
        if (blob && blob.size <= 900 * 1024) return { blob, b64: await toB64(blob), mime: "image/jpeg" };
      }
      throw new Error("não consegui reduzir a foto");
    } finally { URL.revokeObjectURL(u); }
  }
  async function chamarLeitura(payload) {
    const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), 45000);
    try {
      const { data: { session: s } } = await sb.auth.getSession();
      const r = await fetch(CFG.supabaseUrl + "/functions/v1/ler-foto", {
        method: "POST", signal: ctrl.signal,
        headers: { "Content-Type": "application/json", apikey: CFG.supabaseKey, Authorization: "Bearer " + (s?.access_token || "") },
        body: JSON.stringify(payload)
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return { erro: j.erro || ("erro " + r.status), status: r.status };
      return j;
    } catch (e) { return { erro: e.name === "AbortError" ? "demorou demais, tente de novo" : "sem conexão com o servidor" }; }
    finally { clearTimeout(timer); }
  }
  async function ler(t, file) {
    if (!file) return;
    if (!nucleo.user) { msg("Entre com sua conta para ler as fotos.", "bad"); return; }
    tileState(t, null, "preparando foto…", "busy");
    let p; try { p = await prep(file); } catch (e) { tileState(t, null, e.message || "foto não suportada", "err"); return; }
    const { blob, b64, mime } = p; const url = URL.createObjectURL(blob);
    tileState(t, url, "lendo…", "busy");
    const ultimoKm = entries.reduce((a, e) => Math.max(a, e.km), 0) || undefined;
    const r = await chamarLeitura({ tipo: t, imagem: b64, mime, ultimoKm });
    if (!r || r.erro) {
      let txt = r?.erro || "não consegui ler";
      if (/limite/.test(txt)) txt = "limite grátis, aguarde 1 min";
      else if (r?.status === 401) txt = "sessão expirou, entre de novo";
      else if (r?.status >= 500) console.warn("ler-foto", r);
      tileState(t, url, txt, "err"); return;
    }
    if (t === "painel") {
      const km = kmParse(r.km);
      if (km) { fill("km", String(km)); tileState(t, url, `${fKm(km)} km` + (r.confianca === "baixa" ? " · confira" : ""), r.confianca === "baixa" ? "err" : "ok"); }
      else tileState(t, url, "KM não encontrado", "err");
    } else {
      const l = dec(r.litros), tot = dec(r.total), pr = dec(r.precoLitro);
      if (l) fill("litros", toField(l, 3)); if (tot) fill("total", toField(tot, 2)); if (pr) fill("preco", toField(pr, 3));
      if (comb !== "misto" && (r.combustivel === "gasolina" || r.combustivel === "etanol")) setComb(r.combustivel);
      if (typeof r.data === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.data)) $("#f-data").value = r.data;
      completarValores();
      if (l) tileState(t, url, `${fN(l, 2)} L${r.combustivel ? " · " + NOMES[r.combustivel] : ""}`, "ok"); else tileState(t, url, "litros não encontrados", "err");
    }
  }
  function bindInput(inp, t) { inp.onchange = () => { const f = inp.files && inp.files[0]; ler(t, f); inp.value = ""; }; }
  bindInput($("#in-painel"), "painel"); bindInput($("#in-nota"), "nota");
  $("#g-painel").onchange = (e) => { ler("painel", e.target.files[0]); e.target.value = ""; };
  $("#g-nota").onchange = (e) => { ler("nota", e.target.files[0]); e.target.value = ""; };

  // ---------------------------------------------------------------- manutenção do carro
  // Itens (o que acompanhar e de quanto em quanto km/meses) e serviços feitos. O KM é sempre o do painel,
  // o mesmo que a oficina anota, então não leva o fator do pneu. Vence o que chegar primeiro: km ou prazo.
  const esc = nucleo.esc;
  const SUGESTOES = [
    { nome: "Óleo e filtro de óleo", km: 10000, meses: 12 },
    { nome: "Filtro de ar do motor", km: 20000, meses: 24 },
    { nome: "Filtro do ar-condicionado", km: 10000, meses: 12 },
    { nome: "Fluido de freio", km: null, meses: 24 },
    { nome: "Alinhamento e balanceamento", km: 10000, meses: null },
    { nome: "Rodízio dos pneus", km: 10000, meses: null },
    { nome: "Pastilhas de freio", km: 30000, meses: null }
  ];
  const AVISO_KM = 1000, AVISO_DIAS = 30;
  let itens = [], servicos = [], manutLoaded = false, manutErro = null, editServ = null, editItem = null, pendM = null, pendMTimer = null, warnedM = null;

  const parseD = (s) => { const [y, m, d] = s.split("-").map(Number); return Date.UTC(y, m - 1, d, 12); };
  const diasEntre = (a, b) => Math.round((parseD(b) - parseD(a)) / 86400000);
  function addMeses(s, n) {
    const [y, m, d] = s.split("-").map(Number), t = (m - 1) + n, yy = y + Math.floor(t / 12), mm = ((t % 12) + 12) % 12;
    const ult = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
    return `${yy}-${String(mm + 1).padStart(2, "0")}-${String(Math.min(d, ult)).padStart(2, "0")}`;
  }
  const fPrazo = (dias) => { const a = Math.abs(dias); return a >= 60 ? `${Math.round(a / 30.44)} meses` : `${a} ${a === 1 ? "dia" : "dias"}`; };
  const regraTxt = (it) => [it.km && `${fKm(it.km)} km`, it.meses && `${it.meses} ${it.meses === 1 ? "mês" : "meses"}`].filter(Boolean).join(" ou ");

  // maior KM conhecido: abastecimentos e serviços
  function kmAtual() {
    let k = 0; for (const e of entries) k = Math.max(k, e.km); for (const s of servicos) if (s.km) k = Math.max(k, s.km);
    return k || null;
  }
  function statusItem(it) {
    const regs = servicos.filter((s) => s.itemId === it.id).sort((a, b) => a.data < b.data ? 1 : a.data > b.data ? -1 : (b.km || 0) - (a.km || 0));
    const last = regs[0]; if (!last) return { it, estado: "sem", last: null };
    const kmA = kmAtual(), h = hoje();
    const proxKm = it.km && last.km != null ? last.km + it.km : null, proxData = it.meses ? addMeses(last.data, it.meses) : null;
    const faltaKm = proxKm != null && kmA != null ? proxKm - kmA : null, faltaDias = proxData ? diasEntre(h, proxData) : null;
    const fr = []; if (faltaKm != null) fr.push(1 - faltaKm / it.km); if (faltaDias != null) fr.push(1 - faltaDias / (it.meses * 30.44));
    if (!fr.length) return { it, estado: "sem", last };
    const atrasado = (faltaKm != null && faltaKm < 0) || (faltaDias != null && faltaDias < 0);
    const breve = !atrasado && ((faltaKm != null && faltaKm <= AVISO_KM) || (faltaDias != null && faltaDias <= AVISO_DIAS));
    return { it, last, proxKm, proxData, faltaKm, faltaDias, uso: Math.max(...fr), estado: atrasado ? "atrasado" : breve ? "breve" : "ok" };
  }
  const ORDEM = { atrasado: 0, breve: 1, ok: 2, sem: 3 };
  const statusTodos = () => itens.map(statusItem).sort((a, b) => ORDEM[a.estado] - ORDEM[b.estado] || (b.uso || 0) - (a.uso || 0) || a.it.nome.localeCompare(b.it.nome, "pt-BR"));

  function renderManut() {
    const lista = $("#manut-lista"); if (!lista) return;
    const erro = $("#manutErro"); erro.hidden = !manutErro; erro.textContent = manutErro || "";
    const res = $("#manutRes"), aviso = $("#manut-aviso");
    res.className = "small muted"; aviso.hidden = true;
    renderSelectItem();
    if (manutErro || !manutLoaded) { lista.innerHTML = ""; $("#m-itens-lista").innerHTML = ""; $("#manut-hist").innerHTML = ""; res.textContent = manutErro ? "indisponível" : ""; return; }

    const sts = statusTodos(), atr = sts.filter((x) => x.estado === "atrasado"), bre = sts.filter((x) => x.estado === "breve");
    if (!itens.length) { res.textContent = "configurar"; }
    else if (atr.length) { res.textContent = `${atr.length} atrasado${atr.length > 1 ? "s" : ""}`; res.className = "small bad"; }
    else if (bre.length) { res.textContent = `${bre.length} em breve`; res.className = "small warn"; }
    else if (sts.every((x) => x.estado === "sem")) res.textContent = "sem registros";
    else res.textContent = "tudo em dia";

    if (atr.length || bre.length) {
      const base = atr.length
        ? (atr.length === 1 ? `Manutenção atrasada: ${atr[0].it.nome}` : `${atr.length} itens de manutenção atrasados`) + (bre.length ? ` (+${bre.length} em breve)` : "")
        : (bre.length === 1 ? `Manutenção em breve: ${bre[0].it.nome}` : `${bre.length} itens de manutenção chegando`);
      aviso.textContent = base; aviso.classList.toggle("bad", !!atr.length); aviso.hidden = false;
    }

    if (!itens.length) {
      lista.innerHTML = `<div class="mf-empty"><p>Acompanhe óleo, filtros, freios e pneus: o app avisa quando o KM ou o prazo estiver chegando.</p>
        <button type="button" class="btn" data-sugestoes>Usar itens sugeridos</button>
        <p class="small muted">São intervalos comuns, que você pode ajustar. Confira no manual do carro.</p></div>`;
    } else {
      const badge = { atrasado: "Atrasado", breve: "Em breve", ok: "Em dia", sem: "Sem registro" };
      lista.innerHTML = sts.map((st) => {
        const it = st.it; let sub;
        if (st.estado === "sem") sub = `<span>A cada ${regraTxt(it)}. ${st.last ? "Falta o KM do último serviço para calcular." : "Registre o último serviço feito para começar a contar."}</span>`;
        else {
          const p = [];
          if (st.proxKm != null) p.push(st.faltaKm < 0 ? `<b>${fKm(st.proxKm)} km</b> (passou ${fKm(-st.faltaKm)} km)` : `<b>${fKm(st.proxKm)} km</b> (faltam ${fKm(st.faltaKm)} km)`);
          if (st.proxData) p.push(st.faltaDias < 0 ? `<b>${fData(st.proxData)}</b> (venceu há ${fPrazo(st.faltaDias)})` : `<b>${fData(st.proxData)}</b> (${st.faltaDias === 0 ? "hoje" : "faltam " + fPrazo(st.faltaDias)})`);
          sub = `<span>Próxima: ${p.join(" ou ")}</span><span>Última: ${fData(st.last.data)}${st.last.km != null ? ` · ${fKm(st.last.km)} km` : ""}</span>`;
        }
        const w = st.estado === "sem" ? 0 : Math.max(2, Math.min(100, Math.round(st.uso * 100)));
        return `<div class="mf-mit ${st.estado}"><div class="topo"><span class="nome">${esc(it.nome)}</span><span class="badge m-${st.estado}">${badge[st.estado]}</span></div>
          ${st.estado === "sem" ? "" : `<div class="mf-prog" role="img" aria-label="${w}% do intervalo usado"><i style="width:${w}%"></i></div>`}
          <div class="sub">${sub}</div><div class="ops"><button type="button" class="link" data-fiz="${it.id}">Registrar serviço</button></div></div>`;
      }).join("");
    }

    $("#m-itens-lista").innerHTML = itens.length ? itens.map((it) => `<div class="mf-irow"><div class="t"><b>${esc(it.nome)}</b><span>a cada ${regraTxt(it)}</span></div>
      <div class="ops"><button type="button" class="link" data-iedit="${it.id}">Editar</button><button type="button" class="link danger" data-idel="${it.id}">${pendM === "i:" + it.id ? "Toque de novo" : "Excluir"}</button></div></div>`).join("")
      : `<button type="button" class="btn" data-sugestoes>Usar itens sugeridos</button>`;

    const hist = [...servicos].sort((a, b) => a.data < b.data ? 1 : a.data > b.data ? -1 : (b.km || 0) - (a.km || 0)), h = hoje();
    const gasto12 = hist.filter((s) => s.valor && diasEntre(s.data, h) <= 365 && diasEntre(s.data, h) >= 0).reduce((a, s) => a + s.valor, 0);
    $("#manut-hist").innerHTML = `<div class="mf-ihist-t"><h3>Serviços feitos</h3><span class="small muted">${hist.length ? (gasto12 ? `Últimos 12 meses: <b>${fR(gasto12)}</b>` : `${hist.length} ${hist.length === 1 ? "registro" : "registros"}`) : ""}</span></div>
      ${hist.length ? `<div class="mf-lista">${hist.map((s) => `<details class="mf-row"${pendM === "s:" + s.id ? " open" : ""}>
        <summary><span class="l"><b>${fData(s.data)}</b><span>${esc(s.nome)}</span><span class="sub">${s.km != null ? fKm(s.km) + " km" : "sem KM"}${s.local ? " · " + esc(s.local) : ""}</span></span>
          <span class="valor">${s.valor != null ? fR(s.valor) : ""}</span></summary>
        <div class="mf-det">${s.obs ? `<span>${esc(s.obs)}</span>` : ""}
          <div class="ops"><button type="button" class="link" data-sedit="${s.id}">Editar</button><button type="button" class="link danger" data-sdel="${s.id}">${pendM === "s:" + s.id ? "Toque de novo para excluir" : "Excluir"}</button></div></div>
      </details>`).join("")}</div>` : `<p class="small muted" style="margin:0">Os serviços que você registrar aparecem aqui, do mais recente para o mais antigo.</p>`}`;
  }

  function renderSelectItem() {
    const sel = $("#m-item"), prev = sel.value;
    sel.innerHTML = itens.map((it) => `<option value="${it.id}">${esc(it.nome)}</option>`).join("") + `<option value="">Outro serviço…</option>`;
    sel.value = [...sel.options].some((o) => o.value === prev) ? prev : (itens[0] ? itens[0].id : "");
    $("#m-nome-l").hidden = sel.value !== "";
  }
  $("#m-item").onchange = () => { $("#m-nome-l").hidden = $("#m-item").value !== ""; };

  async function carregarManut() {
    if (!nucleo.user) return;
    const [a, b] = await Promise.all([
      sb.from("manut_itens").select("id,nome,km_intervalo,meses_intervalo").order("criado_em", { ascending: true }),
      sb.from("manutencoes").select("id,item_id,nome,data,km,valor,local,obs").order("data", { ascending: false })
    ]);
    manutLoaded = true; const err = a.error || b.error;
    if (err) {
      manutErro = err.code === "42P01" || err.code === "PGRST205" || /schema cache|does not exist|manut_itens|manutencoes/i.test(err.message || "")
        ? "A manutenção ainda não foi ativada no banco. Rode o arquivo supabase/migracao-manutencao.sql no SQL Editor do Supabase."
        : erroTexto("carregar a manutenção", err);
      itens = []; servicos = [];
    } else {
      manutErro = null;
      itens = a.data.map((r) => ({ id: r.id, nome: r.nome, km: r.km_intervalo, meses: r.meses_intervalo }));
      servicos = b.data.map((r) => ({ id: r.id, itemId: r.item_id, nome: r.nome, data: r.data, km: r.km, valor: r.valor == null ? null : Number(r.valor), local: r.local, obs: r.obs }));
    }
    renderManut();
  }

  function manutMsg(text, kind) { const m = $("#manutMsg"); if (!text) { m.hidden = true; return; } m.textContent = text; m.className = "mf-msg " + kind; m.hidden = false; }
  function itemMsg(text, kind) { const m = $("#itemMsg"); if (!text) { m.hidden = true; return; } m.textContent = text; m.className = "mf-msg " + kind; m.hidden = false; }
  function pedirDeNovo(chave) { pendM = chave; clearTimeout(pendMTimer); pendMTimer = setTimeout(() => { pendM = null; renderManut(); }, 4000); renderManut(); }
  function abrirManut(el) { $("#manut").open = true; (el || $("#manut-card")).scrollIntoView({ behavior: "smooth", block: "start" }); }

  // ---- serviço feito
  function resetServ() {
    editServ = null; warnedM = null; manutMsg();
    $("#m-data").value = hoje(); $("#m-km").value = kmAtual() || ""; ["valor", "local", "obs", "nome"].forEach((k) => { $("#m-" + k).value = ""; });
    $("#m-salvar").textContent = "Salvar serviço"; renderSelectItem();
  }
  function abrirServ(itemId, serv) {
    resetServ();
    if (serv) {
      editServ = serv.id; $("#m-item").value = serv.itemId && itens.some((i) => i.id === serv.itemId) ? serv.itemId : "";
      $("#m-nome").value = serv.nome; $("#m-data").value = serv.data; $("#m-km").value = serv.km ?? "";
      $("#m-valor").value = serv.valor == null ? "" : toField(serv.valor, 2); $("#m-local").value = serv.local || ""; $("#m-obs").value = serv.obs || "";
      $("#m-salvar").textContent = "Salvar alteração"; manutMsg(`Editando o serviço de ${fData(serv.data)}.`, "warn");
    } else if (itemId) $("#m-item").value = itemId;
    $("#m-nome-l").hidden = $("#m-item").value !== "";
    $("#manut-form-det").open = true; abrirManut($("#manut-form-det"));
  }
  $("#m-cancelar").onclick = () => { resetServ(); $("#manut-form-det").open = false; };
  $("#m-salvar").onclick = async () => {
    if (!nucleo.user) return manutMsg("Entre com sua conta para salvar.", "bad");
    const itemId = $("#m-item").value || null, it = itens.find((x) => x.id === itemId), nome = it ? it.nome : $("#m-nome").value.trim();
    if (!nome) return manutMsg("Diga qual foi o serviço.", "bad");
    const data = $("#m-data").value; if (!data) return manutMsg("Informe a data do serviço.", "bad");
    if (data > hoje()) return manutMsg("A data está no futuro. Confira.", "bad");
    const kmRaw = $("#m-km").value.trim(), km = kmRaw ? kmParse(kmRaw) : null; if (kmRaw && km == null) return manutMsg("KM inválido.", "bad");
    if (it && it.km && !it.meses && km == null) return manutMsg("Para esse item, informe o KM do painel no dia do serviço.", "bad");
    const vRaw = $("#m-valor").value.trim(), valor = vRaw ? (/^[0.,\s]*$/.test(vRaw) ? 0 : dec(vRaw)) : null; if (vRaw && valor == null) return manutMsg("Valor inválido.", "bad");
    const kmA = kmAtual();
    if (km && kmA && km > kmA + 2000 && warnedM !== km) { warnedM = km; return manutMsg(`São ${fKm(km - kmA)} km a mais que o último KM conhecido (${fKm(kmA)}). Se estiver certo, toque em Salvar de novo.`, "warn"); }
    const row = { item_id: itemId, nome, data, km, valor: valor == null ? null : +valor.toFixed(2), local: $("#m-local").value.trim() || null, obs: $("#m-obs").value.trim() || null, atualizado_em: new Date().toISOString() };
    const btn = $("#m-salvar"); btn.disabled = true; const eraEdicao = !!editServ;
    const { error } = await (eraEdicao ? sb.from("manutencoes").update(row).eq("id", editServ) : sb.from("manutencoes").insert(row));
    btn.disabled = false;
    if (error) return manutMsg(erroTexto("salvar o serviço", error), "bad");
    resetServ(); $("#manut-form-det").open = false; nucleo.toast(eraEdicao ? "Serviço alterado." : "Serviço salvo."); carregarManut();
  };

  // ---- itens e intervalos
  function resetItem() { editItem = null; ["nome", "km", "meses"].forEach((k) => { $("#i-" + k).value = ""; }); $("#i-salvar").textContent = "Adicionar item"; $("#i-cancelar").hidden = true; itemMsg(); }
  $("#i-cancelar").onclick = resetItem;
  $("#i-salvar").onclick = async () => {
    if (!nucleo.user) return itemMsg("Entre com sua conta para salvar.", "bad");
    const nome = $("#i-nome").value.trim(); if (!nome) return itemMsg("Dê um nome ao item.", "bad");
    const kmRaw = $("#i-km").value.trim(), mRaw = $("#i-meses").value.trim();
    const km = kmRaw ? kmParse(kmRaw) : null, meses = mRaw ? parseInt(mRaw.replace(/\D/g, ""), 10) : null;
    if (kmRaw && (!km || km > 500000)) return itemMsg("KM do intervalo inválido.", "bad");
    if (mRaw && (!meses || meses > 120)) return itemMsg("Prazo em meses inválido (1 a 120).", "bad");
    if (!km && !meses) return itemMsg("Informe o intervalo em km, em meses ou nos dois.", "bad");
    const btn = $("#i-salvar"); btn.disabled = true; const eraEdicao = !!editItem, id = editItem;
    const row = { nome, km_intervalo: km, meses_intervalo: meses };
    let { error } = await (eraEdicao ? sb.from("manut_itens").update(row).eq("id", id) : sb.from("manut_itens").insert(row));
    if (!error && eraEdicao) ({ error } = await sb.from("manutencoes").update({ nome }).eq("item_id", id)); // serviços antigos acompanham o novo nome
    btn.disabled = false;
    if (error) return itemMsg(erroTexto("salvar o item", error), "bad");
    resetItem(); nucleo.toast(eraEdicao ? "Item alterado." : "Item adicionado."); carregarManut();
  };
  async function usarSugestoes(btn) {
    if (!nucleo.user) return; btn.disabled = true;
    const t0 = Date.now(), rows = SUGESTOES.map((s, i) => ({ nome: s.nome, km_intervalo: s.km, meses_intervalo: s.meses, criado_em: new Date(t0 + i).toISOString() }));
    const { error } = await sb.from("manut_itens").insert(rows); btn.disabled = false;
    if (error) { manutErro = erroTexto("criar os itens", error); renderManut(); return; }
    nucleo.toast("Itens criados. Registre o último serviço de cada um para começar a contar."); carregarManut();
  }

  // ---- cliques nas listas
  $("#manut-card").addEventListener("click", async (ev) => {
    const t = ev.target;
    const fiz = t.closest("[data-fiz]"), sug = t.closest("[data-sugestoes]"), ie = t.closest("[data-iedit]"), idl = t.closest("[data-idel]"), se = t.closest("[data-sedit]"), sd = t.closest("[data-sdel]");
    if (fiz) return abrirServ(fiz.dataset.fiz);
    if (sug) return usarSugestoes(sug);
    if (se) { const s = servicos.find((x) => x.id === se.dataset.sedit); if (s) abrirServ(null, s); return; }
    if (ie) {
      const it = itens.find((x) => x.id === ie.dataset.iedit); if (!it) return; resetItem(); editItem = it.id;
      $("#i-nome").value = it.nome; $("#i-km").value = it.km ?? ""; $("#i-meses").value = it.meses ?? "";
      $("#i-salvar").textContent = "Salvar item"; $("#i-cancelar").hidden = false; itemMsg(`Editando: ${it.nome}.`, "warn");
      $("#i-nome").scrollIntoView({ behavior: "smooth", block: "center" }); return;
    }
    if (idl) {
      const chave = "i:" + idl.dataset.idel; if (pendM !== chave) return pedirDeNovo(chave);
      pendM = null; clearTimeout(pendMTimer);
      const { error } = await sb.from("manut_itens").delete().eq("id", idl.dataset.idel);
      if (error) return itemMsg(erroTexto("excluir o item", error), "bad");
      if (editItem === idl.dataset.idel) resetItem(); nucleo.toast("Item excluído. Os serviços já feitos continuam no histórico."); return carregarManut();
    }
    if (sd) {
      const chave = "s:" + sd.dataset.sdel; if (pendM !== chave) return pedirDeNovo(chave);
      pendM = null; clearTimeout(pendMTimer);
      const { error } = await sb.from("manutencoes").delete().eq("id", sd.dataset.sdel);
      if (error) return manutMsg(erroTexto("excluir o serviço", error), "bad");
      if (editServ === sd.dataset.sdel) resetServ(); nucleo.toast("Serviço excluído."); carregarManut();
    }
  });
  $("#manut-aviso").onclick = () => abrirManut();

  // ---------------------------------------------------------------- menu
  $("#menu-btn").addEventListener("click", (e) => { e.stopPropagation(); $("#menu").hidden = !$("#menu").hidden; });
  document.addEventListener("click", (e) => { if (!e.target.closest("#menu")) $("#menu").hidden = true; });

  // ---------------------------------------------------------------- início
  $("#f-data").value = hoje(); $("#m-data").value = hoje();
  render();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  nucleo.comecar();
})();
