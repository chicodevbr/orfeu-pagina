/* Orfeu: a página. Busca no catálogo, lê os campos e mostra o veredito (orfeu.js). */
(function () {
  "use strict";

  var O = window.Orfeu;
  var dados = null;
  var base = null;
  var indice = [];
  var atual = null; // disco do catálogo, ou {manual: true}
  var ultimo = null; // o último veredito mostrado, para o "Comprei"
  var REPOSITORIO = "https://github.com/chicodevbr/orfeu";

  var $ = function (id) { return document.getElementById(id); };
  var q = $("q");
  var resultados = $("resultados");

  function guardado(chave, valor) {
    try {
      if (valor === undefined) return localStorage.getItem(chave);
      if (valor === null || valor === "") localStorage.removeItem(chave);
      else localStorage.setItem(chave, valor);
    } catch (e) { /* armazenamento bloqueado: segue sem */ }
    return null;
  }

  function texto(tag, conteudo, classe) {
    var el = document.createElement(tag);
    if (conteudo !== undefined) el.textContent = conteudo;
    if (classe) el.className = classe;
    return el;
  }

  // Prensagem da lista de desejos que o catálogo não traz entra nele, para a busca achar.
  function juntarDesejos(d) {
    var ja = {};
    d.discos.forEach(function (x) { if (x.discogs) ja[x.discogs] = true; });
    var listas = [d.desejos || []];
    (d.alvos_curados || []).forEach(function (c) { listas.push(c.itens); });
    [].concat.apply([], listas).forEach(function (w) {
      w.ed.forEach(function (e) {
        if (ja[e.discogs]) return;
        ja[e.discogs] = true;
        d.discos.push({ a: w.a, t: w.t, ka: w.ka, kt: w.kt, ano: e.ano, selo: e.selo, catno: e.catno,
          ref: e.ref, nv: e.nv, tem: e.tem, discogs: e.discogs, origem: "desejo" });
      });
    });
  }

  // Disco do plano que o catálogo não traz (Coisas) também entra na busca.
  function juntarPlano(d) {
    var ids = {}, nomes = {};
    d.discos.forEach(function (x) { if (x.discogs) ids[x.discogs] = true; nomes[x.ka + "|" + x.kt] = true; });
    ((d.plano && d.plano.discos) || []).forEach(function (p) {
      if (nomes[p.ka + "|" + p.kt] || p.ed.some(function (i) { return ids[i]; })) return;
      d.discos.push({ a: p.a, t: p.t, ka: p.ka, kt: p.kt, ano: p.ano, selo: p.selo, catno: p.catno, origem: "plano" });
    });
  }

  function carregar() {
    fetch("dados.json")
      .then(function (r) { return r.json(); })
      .then(function (d) {
        dados = d;
        // Sem desconto do pix no config (o preço digitado já é o pago), a chave "Pix −5%" some.
        $("pix").parentNode.hidden = !Number(d.config.desconto_pix);
        juntarDesejos(d);
        juntarPlano(d);
        base = new O.Base(d);
        indice = d.discos.map(function (disco) {
          var palheiro = [disco.a, disco.t, disco.selo || "", disco.catno || ""].join(" ");
          return { disco: disco, palheiro: " " + O.chave(palheiro) + " " + (disco.catno || "").replace(/\D/g, "") };
        });
        $("estado-dados").textContent =
          d.discos.length.toLocaleString("pt-BR") + " DISCOS · " + d.gerado_em.split("-").reverse().join(".");
        prepararSurpresas();
        prepararSessao();
        prepararPlano();
        prepararAlvos();
        if (q.value) buscar();
      })
      .catch(function () {
        $("estado-dados").textContent = "SEM DADOS: ABRA UMA VEZ COM SINAL";
      });
  }

  function buscar() {
    resultados.innerHTML = "";
    $("lacrado-resultado").innerHTML = "";
    mostrarSurpresas();
    var termo = O.chave(q.value);
    if (!termo || !dados) return;
    if (pareceCodigo(q.value)) {
      var lac = texto("li");
      var botaoLac = texto("button", "Lacrado? Conferir se “" + q.value.trim() + "” é oficial →", "outro");
      botaoLac.type = "button";
      botaoLac.addEventListener("click", conferirLacrado);
      lac.appendChild(botaoLac);
      resultados.appendChild(lac);
    }
    var palavras = termo.split(" ");
    var achados = indice.filter(function (item) {
      return palavras.every(function (p) { return item.palheiro.indexOf(p) >= 0; });
    });
    achados.sort(function (a, b) {
      var ma = a.disco.origem === "meus" ? 0 : 1, mb = b.disco.origem === "meus" ? 0 : 1;
      return ma - mb || (b.disco.tem || 0) - (a.disco.tem || 0);
    });
    achados.slice(0, 30).forEach(function (item) {
      resultados.appendChild(itemDisco(item.disco));
    });
    if (token()) {
      var vivo = texto("li");
      var botaoVivo = texto("button", "Buscar no Discogs ao vivo →", "outro");
      botaoVivo.type = "button";
      botaoVivo.addEventListener("click", function () { buscarAoVivo(q.value.trim()); });
      vivo.appendChild(botaoVivo);
      resultados.appendChild(vivo);
    }
    resultados.appendChild(itemNaoAchei());
  }

  function itemNaoAchei() {
    var li = texto("li");
    var outro = texto("button", "Não achei → avaliar outro disco", "outro");
    outro.type = "button";
    outro.addEventListener("click", function () { abrir(null); });
    li.appendChild(outro);
    return li;
  }

  // Consulta ao vivo (fase 2): com sinal e token, qualquer disco do Discogs vira ficha e veredito.
  function token() {
    return (guardado("discogs_token") || "").trim();
  }

  function aviso(mensagem) {
    resultados.innerHTML = "";
    resultados.appendChild(texto("li", mensagem, "vazio"));
  }

  function buscarAoVivo(termo) {
    if (!termo) return;
    var cliente = new window.OrfeuAoVivo.Cliente(token());
    aviso("Consultando o Discogs…");
    cliente.procurar(termo).then(function (lista) {
      resultados.innerHTML = "";
      if (!lista.length) resultados.appendChild(texto("li", "O Discogs não achou nada em vinil.", "vazio"));
      lista.forEach(function (r) {
        var li = texto("li");
        var botao = texto("button");
        botao.type = "button";
        botao.appendChild(texto("span", (r.a ? r.a + " – " : "") + r.t, "titulo"));
        var detalhe = [r.pais, r.ano, r.selo, r.catno].filter(Boolean).join(" · ");
        if (base.posse(O.chave(r.a, true), O.chave(r.t), r.discogs, []).tenho) detalhe += " · já tenho";
        botao.appendChild(texto("span", detalhe, "tecnico"));
        botao.addEventListener("click", function () {
          aviso("Abrindo a ficha no Discogs…");
          var conhecido = function (k) { return !!base.artista(null, k); };
          cliente.disco(r.discogs, new Date().toISOString().slice(0, 10), O.chave, conhecido)
            .then(abrir)
            .catch(function (e) { falhaAoVivo(e); });
        });
        li.appendChild(botao);
        resultados.appendChild(li);
      });
      resultados.appendChild(itemNaoAchei());
    }).catch(falhaAoVivo);
  }

  // Importar: as edições oficiais do álbum (o master do Discogs) com o custo em casa; tocar numa
  // abre a conta linha a linha, com o frete ajustável e o preço de uma loja que já cobra o imposto.
  var importacao = null;
  function prepararImportar() {
    importacao = null;
    $("importar").hidden = !(atual && atual.discogs);
    $("importar-ver").hidden = false;
    $("importar-lista").innerHTML = "";
    $("importar-conta").hidden = true;
  }
  function emCasa(e) {
    if (!e.ref) return null;
    return e.pais === "Brazil" ? O.custoEmCasa(e.ref, dados.config) : O.custoDoExterior(e.ref, dados.config);
  }
  // Piso suspeito (muitas cópias, anúncio baratíssimo: quase sempre cópia ruim) fica fora da comparação.
  function suspeita(e) { return !!e.ref && O.pisoSuspeito(e.ref, e.nv, dados.config); }
  function nomeEdicao(e) {
    return [e.selo, e.ano || "s/ data"].filter(Boolean).join(" ") + (e.pais && e.pais !== "Brazil" ? " · " + e.pais : "");
  }
  function verImportar() {
    var lugar = $("importar-lista");
    lugar.innerHTML = "";
    if (!token()) {
      lugar.appendChild(texto("p", "Precisa do token do Discogs: cole em Mais › Ajustes.", "nota-importar"));
      return;
    }
    $("importar-ver").hidden = true;
    lugar.appendChild(texto("p", "Consultando as edições no Discogs…", "nota-importar"));
    var disco = atual;
    new window.OrfeuAoVivo.Cliente(token()).edicoes(disco.discogs).then(function (r) {
      if (atual !== disco) return;
      importacao = r;
      desenharImportar();
    }).catch(function (e) {
      lugar.innerHTML = "";
      lugar.appendChild(texto("p", "Consulta: " + e.message + ".", "nota-importar"));
      $("importar-ver").hidden = false;
    });
  }
  function desenharImportar() {
    var lugar = $("importar-lista");
    lugar.innerHTML = "";
    var edicoes = importacao.edicoes;
    if (!edicoes.length) {
      lugar.appendChild(texto("p", "O Discogs não tem outras edições oficiais deste álbum.", "nota-importar"));
      return;
    }
    lugar.appendChild(texto("p", "Só edições oficiais · menor anúncio no Discogs hoje", "nota-importar"));
    var lista = texto("ul", null, "lista-discos");
    edicoes.forEach(function (e) {
      var li = texto("li");
      var botao = texto("button");
      botao.type = "button";
      var custo = emCasa(e);
      botao.appendChild(texto("span", custo ? "~" + O.reais(custo) : "sem anúncio", "em-casa"));
      var titulo = texto("span", null, "titulo");
      if (e.pais === "Brazil") titulo.appendChild(texto("span", "BR", "selo-alvo"));
      titulo.appendChild(document.createTextNode(nomeEdicao(e)));
      botao.appendChild(titulo);
      botao.appendChild(texto("span", [e.catno, e.nv ? e.nv + " à venda" : "", e.ref ? O.reais(e.ref) : "",
        e.ref ? (e.pais === "Brazil" ? "frete no Brasil" : "de fora") : "",
        suspeita(e) ? "piso suspeito: cópia ruim?" : ""].filter(Boolean).join(" · "), "tecnico"));
      botao.disabled = !e.ref;
      botao.addEventListener("click", function () { abrirConta(e); });
      li.appendChild(botao);
      lista.appendChild(li);
    });
    lugar.appendChild(lista);
    var br = melhorBr();
    var fora = edicoes.filter(function (e) { return e.pais !== "Brazil" && e.ref && !suspeita(e); })
      .sort(function (a, b) { return emCasa(a) - emCasa(b); })[0];
    if (br && fora) {
      var cb = emCasa(br), cf = emCasa(fora);
      lugar.appendChild(texto("p", cb <= cf
        ? "A brasileira chega em casa por " + O.reais(cb) + "; a importada mais em conta, por ~" + O.reais(cf) + "."
        : "A importada mais em conta (~" + O.reais(cf) + ") sai abaixo da brasileira (" + O.reais(cb) + ").",
        "aviso-importar"));
    }
    var f = dados.config.frete;
    lugar.appendChild(texto("p", "\"De fora\" é estimativa: anúncio + " + O.reais(f.exterior) + " de frete, " +
      Math.round(f.imposto_exterior * 100) + "% de imposto, ICMS " + Math.round(f.icms * 100) + "% e " +
      O.reais(f.taxa_correios) + " dos Correios. O Discogs não diz de onde é o vendedor.", "nota-importar"));
  }
  function melhorBr() {
    return importacao.edicoes.filter(function (e) { return e.pais === "Brazil" && e.ref && !suspeita(e); })
      .sort(function (a, b) { return a.ref - b.ref; })[0] || null;
  }
  var contaAtual = null;
  function abrirConta(e) {
    contaAtual = e;
    $("importar-conta").hidden = false;
    $("conta-titulo").textContent = (importacao.titulo || "") + " · " + nomeEdicao(e);
    $("conta-frete").value = e.pais === "Brazil" ? dados.config.frete.brasil : dados.config.frete.exterior;
    $("conta-loja").value = "";
    desenharConta();
    $("importar-conta").scrollIntoView({ block: "start" });
  }
  function desenharConta() {
    var e = contaAtual;
    if (!e) return;
    var frete = numero("conta-frete");
    var linhas = $("conta-linhas");
    linhas.innerHTML = "";
    var linha = function (rotulo, valor) {
      var d = texto("div");
      d.appendChild(texto("dt", rotulo));
      d.appendChild(texto("dd", valor));
      linhas.appendChild(d);
    };
    var total;
    if (e.pais === "Brazil") {
      total = Math.round((e.ref + (frete || 0)) * 100) / 100;
      linha("Disco (menor anúncio)", O.reais(e.ref));
      linha("Frete no Brasil", "+ " + O.reais(frete || 0));
    } else {
      var c = O.contaDoExterior(e.ref, dados.config, frete == null ? 0 : frete);
      total = c.total;
      var f = dados.config.frete;
      linha("Disco (menor anúncio)", O.reais(c.disco));
      linha("Frete de fora", "+ " + O.reais(c.frete));
      linha("Imposto " + Math.round(f.imposto_exterior * 100) + "%", "+ " + O.reais(c.imposto));
      linha("ICMS " + Math.round(f.icms * 100) + "% (por dentro)", "+ " + O.reais(c.icms));
      linha("Taxa dos Correios", "+ " + O.reais(c.correios));
    }
    linha("Em casa", "~" + O.reais(total));
    var loja = numero("conta-loja");
    var comparar = $("conta-comparar");
    comparar.hidden = loja == null;
    if (loja != null) {
      var dif = Math.round((total - loja) * 100) / 100;
      comparar.textContent = "Na loja por " + O.reais(loja) + ": " + (dif > 0
        ? "sai " + O.reais(dif) + " mais barato que pelo Discogs, sem surpresa na alfândega."
        : dif < 0 ? "sai " + O.reais(-dif) + " mais caro que pelo Discogs (estimativa)."
        : "dá o mesmo que pelo Discogs.");
    }
    var br = melhorBr();
    var notaBr = $("conta-br");
    notaBr.hidden = !br || br === e;
    if (br && br !== e) {
      notaBr.textContent = "A brasileira (" + nomeEdicao(br) + ") chega por ~" + O.reais(emCasa(br)) +
        ". Importar só vale se for a edição que você quer.";
    }
  }
  $("importar-ver").addEventListener("click", verImportar);
  $("conta-frete").addEventListener("input", desenharConta);
  $("conta-loja").addEventListener("input", desenharConta);

  // Lacrado: o código do plástico → oficial ou não oficial, pelas edições do Discogs (precisa
  // de sinal e do token). Tocar numa edição abre a ficha e o veredito, como na busca ao vivo.
  // Parece código do plástico: só dígitos (código de barras) ou letras + números ("LSP 4813").
  function pareceCodigo(texto) {
    var t = String(texto || "").trim();
    return /^[\d\s-]{8,}$/.test(t) || /^[A-Za-z.]{1,8}[\s.-]?\d[\d\s.-]{2,}$/.test(t);
  }
  function conferirLacrado() {
    var codigo = q.value.trim();
    var lugar = $("lacrado-resultado");
    lugar.innerHTML = "";
    if (!codigo) return;
    if (!token()) {
      lugar.appendChild(texto("p", "Precisa do token do Discogs: cole em Mais › Ajustes."));
      return;
    }
    lugar.appendChild(texto("p", "Consultando o Discogs…"));
    var cliente = new window.OrfeuAoVivo.Cliente(token());
    cliente.conferir(codigo).then(function (lista) {
      desenharLacrado(codigo, window.OrfeuAoVivo.lacrado(lista), cliente);
    }).catch(function (e) {
      lugar.innerHTML = "";
      lugar.appendChild(texto("p", "Consulta: " + e.message + "."));
    });
  }
  function desenharLacrado(codigo, r, cliente) {
    var lugar = $("lacrado-resultado");
    lugar.innerHTML = "";
    var FAIXA = {
      oficial: ["Oficial", "oficial"],
      pirata: ["Não oficial", "pirata"],
      misto: ["Atenção: há edição não oficial", "pirata"],
      nada: ["O Discogs não conhece este código", "pirata"],
    }[r.tipo];
    lugar.appendChild(texto("p", FAIXA[0], "lacrado-faixa " + FAIXA[1]));
    var total = r.oficiais.length + r.piratas.length;
    if (r.tipo === "nada") {
      lugar.appendChild(texto("p", "Confira o número (no código de barras, só os dígitos). Disco sem " +
        "código no Discogs não prova que é pirata, mas pede cuidado com lacrado."));
      return;
    }
    var exemplo = (r.oficiais[0] || r.piratas[0]);
    lugar.appendChild(texto("p", (exemplo.a ? exemplo.a + " – " : "") + exemplo.t + ": " +
      (total === 1 ? "uma edição" : total + " edições") + " com " + codigo + "."));
    if (r.tipo === "misto") {
      lugar.appendChild(texto("p", r.lacradoSuspeito
        ? "Todas as oficiais com esse número são antigas: lacrado e novo, é quase certamente a não oficial."
        : "Há oficial recente e não oficial com esse número: confira pelo código de barras."));
    } else if (r.tipo === "oficial" && r.oficiais.length > 1) {
      lugar.appendChild(texto("p", "Reprensagens usam o mesmo código: o plástico não diz qual delas é."));
    }
    var lista = texto("ul", null, "lista-discos");
    var linha = function (g, pirata) {
      var li = texto("li");
      var botao = texto("button");
      botao.type = "button";
      var titulo = texto("span", null, "titulo");
      titulo.appendChild(texto("span", pirata ? "Não oficial" : "Oficial", pirata ? "selo-pirata" : "selo-alvo"));
      titulo.appendChild(document.createTextNode([g.selo, g.ano || "s/ data", g.pais].filter(Boolean).join(" · ")));
      botao.appendChild(titulo);
      var detalhe = [g.catno, g.versoes > 1 ? g.versoes + " versões" : "", g.tem ? g.tem + " têm" : ""];
      botao.appendChild(texto("span", detalhe.filter(Boolean).join(" · "), "tecnico"));
      botao.addEventListener("click", function () {
        aviso("Abrindo a ficha no Discogs…");
        var conhecido = function (k) { return !!base.artista(null, k); };
        cliente.disco(g.discogs, new Date().toISOString().slice(0, 10), O.chave, conhecido)
          .then(abrir)
          .catch(function (e) { falhaAoVivo(e); });
      });
      li.appendChild(botao);
      lista.appendChild(li);
    };
    r.piratas.forEach(function (g) { linha(g, true); });
    r.oficiais.slice(0, 8).forEach(function (g) { linha(g, false); });
    lugar.appendChild(lista);
    if (r.oficiais.length > 8) lugar.appendChild(texto("p", "E mais " + (r.oficiais.length - 8) + " oficiais.", "tecnico"));
  }
  q.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && token() && /^[\d\s-]{8,}$/.test(q.value.trim())) conferirLacrado();
  });

  function falhaAoVivo(e) {
    aviso("Consulta ao vivo: " + e.message + ".");
    resultados.appendChild(itemNaoAchei());
  }

  // Cópia boa à venda no Brasil (vista por mim ou VG+ de loja BR), com o mês em que foi vista.
  function textoCopiaBoa(discogs) {
    var bom = discogs && dados.precos_bons ? dados.precos_bons[discogs] : null;
    if (!bom) return "";
    var mes = bom[1] ? " em " + bom[1].slice(5, 7) + "/" + bom[1].slice(0, 4) : "";
    if (bom[2] === "fora") return " · importada ~" + O.reais(bom[0]) + " com envio e impostos" + mes;
    return " · cópia boa no Brasil " + O.reais(bom[0]) + mes;
  }

  // Uma linha da lista de discos (busca, todas as surpresas): abre a ficha.
  function itemDisco(d, semSelo) {
    var li = texto("li");
    var botao = texto("button");
    botao.type = "button";
    botao.appendChild(texto("span", d.a + " – " + d.t, "titulo"));
    var detalhe = [d.ano, d.selo, d.catno].filter(Boolean).join(" · ");
    if (d.ref && !O.pisoSuspeito(d.ref, d.nv, dados.config)) detalhe += " · a partir de " + O.reais(d.ref);
    detalhe += textoCopiaBoa(d.discogs);
    if (d.sp) detalhe += " · surpresa";
    var posse = base.posse(d.ka, d.kt, d.discogs, d.pr);
    if (posse.tenho) detalhe += " · já tenho";
    else if (posse.homonimo) detalhe += " · tenho outro com este nome (" + posse.homonimo + ")";
    var linha = texto("span", detalhe, "tecnico");
    var noPlano = !semSelo && !posse.tenho && discoNoPlano(d);
    if (noPlano) linha.appendChild(texto("span", "PLANO", "selo-alvo"));
    else if (!semSelo && !posse.tenho && alvoIds[d.discogs]) linha.appendChild(texto("span", "ALVO", "selo-alvo"));
    botao.appendChild(linha);
    botao.addEventListener("click", function () {
      // Da aba Alvos, o disco abre no Garimpo.
      if (location.hash) { history.pushState(null, "", location.pathname + location.search); mostrarAba(); }
      abrir(d);
    });
    li.appendChild(botao);
    return li;
  }

  // "Procure hoje": uma surpresa sorteada (disco bom, barato e pouco procurado da minha órbita que
  // eu ainda não ouvi), no bloco rosa do Garimpo. A lista inteira é a de Surpresa, em Alvos.
  var surpresas = [];

  function nota(d) {
    return "Nota " + String(d.nota.toFixed(1)).replace(".", ",") + " · " + d.vt + " votos no Discogs";
  }

  function prepararSurpresas() {
    surpresas = dados.discos.filter(function (d) {
      return d.sp && d.ref && !base.posse(d.ka, d.kt, d.discogs, d.pr).tenho;
    });
    mostrarSurpresas();
  }

  // O Garimpo sem busca: os últimos discos e o "Procure hoje".
  function mostrarSurpresas() {
    desenharRecentes();
  }

  // Últimos discos abertos no Garimpo (só neste aparelho), com a capa: tocar abre de novo. A capa
  // vem da lista de desejos ou, com sinal e token, do Discogs (guardada no aparelho).
  function recentesGarimpo() {
    try { return JSON.parse(guardado("garimpo_recentes") || "[]"); } catch (e) { return []; }
  }
  function capaConhecida(id) {
    var achada = "";
    (dados && dados.desejos || []).forEach(function (w) {
      w.ed.forEach(function (e) { if (!achada && e.discogs === id && e.capa) achada = e.capa; });
    });
    return achada;
  }
  function lembrarGarimpo(d) {
    if (!d || d.manual || !d.t) return;
    var antigo = recentesGarimpo();
    var mesmo = antigo.filter(function (r) { return r.a === d.a && r.t === d.t; })[0] || {};
    var lista = antigo.filter(function (r) { return !(r.a === d.a && r.t === d.t); });
    lista.unshift({ a: d.a || "", t: d.t, d: d.discogs || null,
      capa: mesmo.capa || (d.discogs ? capaConhecida(d.discogs) : "") });
    guardado("garimpo_recentes", JSON.stringify(lista.slice(0, 6)));
  }
  function buscarCapas(lista) {
    if (!token()) return;
    var faltam = lista.filter(function (r) { return r.d && !r.capa && !r.semCapa; });
    if (!faltam.length) return;
    var cliente = new window.OrfeuAoVivo.Cliente(token());
    Promise.all(faltam.map(function (r) {
      return cliente.json("/releases/" + r.d).then(function (f) {
        r.capa = f.thumb || "";
        if (!r.capa) r.semCapa = true;
      }).catch(function () { r.semCapa = true; });
    })).then(function () {
      var todas = recentesGarimpo().map(function (x) {
        var nova = faltam.filter(function (r) { return r.a === x.a && r.t === x.t; })[0];
        return nova || x;
      });
      guardado("garimpo_recentes", JSON.stringify(todas));
      desenharRecentes();
    });
  }
  function iniciais(t) {
    return String(t || "").split(/\s+/).filter(Boolean).slice(0, 2)
      .map(function (p) { return p[0]; }).join("").toUpperCase();
  }
  function desenharRecentes() {
    var lugar = $("recentes-garimpo");
    var lista = recentesGarimpo().slice(0, 3);
    lugar.innerHTML = "";
    var livre = !q.value.trim() && $("avaliacao").hidden;
    lugar.hidden = !lista.length || !livre;
    desenharHoje(livre);
    desenharLinhaDoPlano(livre);
    if (lugar.hidden) return;
    lugar.appendChild(texto("p", "Últimos", "recentes-rotulo"));
    var linha = texto("div", null, "recentes-capas");
    lista.forEach(function (r) {
      var b = texto("button", null, "recente");
      b.type = "button";
      b.setAttribute("aria-label", "Abrir de novo: " + (r.a ? r.a + " – " : "") + r.t);
      var capa = texto("span", null, "recente-capa");
      if (r.capa) {
        var img = document.createElement("img");
        img.src = r.capa;
        img.alt = "";
        img.loading = "lazy";
        capa.appendChild(img);
      } else {
        capa.textContent = iniciais(r.t);
      }
      b.appendChild(capa);
      b.appendChild(texto("span", r.t, "recente-titulo"));
      b.addEventListener("click", function () {
        var disco = r.d && catalogoPorId[r.d];
        if (disco) { abrir(disco); return; }
        q.value = (r.a ? r.a + " " : "") + r.t;
        buscar();
        q.focus();
      });
      linha.appendChild(b);
    });
    lugar.appendChild(linha);
    buscarCapas(lista);
  }

  // "Procure hoje" no Garimpo: uma surpresa sorteada, em rosa; o resto fica em Alvos.
  var hoje = null;
  function desenharHoje(livre) {
    var lugar = $("hoje");
    lugar.hidden = !livre || !surpresas.length;
    if (lugar.hidden) return;
    if (!hoje || surpresas.indexOf(hoje) < 0) hoje = surpresas[Math.floor(Math.random() * surpresas.length)];
    var d = hoje;
    $("hoje-rotulo").textContent = "Procure hoje · surpresa do Orfeu";
    $("hoje-titulo").textContent = d.t;
    $("hoje-preco").textContent = d.ref ? O.reais(d.ref).replace(",00", "") : "";
    $("hoje-detalhe").textContent = [d.a, d.ano, d.selo].filter(Boolean).join(" · ");
  }
  $("hoje-disco").addEventListener("click", function () { if (hoje) abrir(hoje); });

  // "Ver mais em Alvos" abre Alvos já em Surpresa.
  $("hoje-mais").addEventListener("click", function () {
    var radio = document.querySelector('input[name="alvos-grupo"][value="surpresa"]');
    if (radio && !radio.checked) {
      radio.checked = true;
      radio.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });

  function abrir(disco) {
    atual = disco || { manual: true };
    $("busca").hidden = true;
    $("avaliacao").hidden = false;
    $("manual").hidden = !atual.manual;
    var ficha = $("ficha");
    ficha.innerHTML = "";
    if (atual.manual) {
      var partes = base.separarArtista(q.value);
      $("m-artista").value = partes.artista;
      $("m-titulo").value = partes.titulo;
      $("ref").value = "";
    } else {
      // Cartão com lombada (selo e catálogo na vertical), como a lombada de um CD.
      var cartao = texto("div", null, "cartao");
      var lombada = texto("div", [disco.selo, disco.catno].filter(Boolean).join(" ") || "ORFEU", "lombada");
      lombada.setAttribute("aria-hidden", "true");
      var corpo = texto("div", null, "cartao-corpo");
      corpo.appendChild(texto("h2", disco.t));
      corpo.appendChild(texto("p", disco.a, "artista"));
      var edicao = [disco.ano, disco.selo, disco.catno].filter(Boolean).join(" · ");
      if (edicao) corpo.appendChild(texto("p", edicao, "tecnico"));
      if (disco.ref) corpo.appendChild(texto("p", referencia(disco), "referencia"));
      if (disco.br) corpo.appendChild(texto("p", copiaBoa(disco), "referencia copia-boa"));
      if (disco.sp) corpo.appendChild(texto("p", "Surpresa: " + disco.sp + " " + nota(disco) + ".", "referencia"));
      if (disco.dest && disco.dest.length) {
        corpo.appendChild(texto("p", "Faixas fortes: " + disco.dest.join("; "), "faixas"));
      }
      if (disco.fx && disco.fx.length) {
        corpo.appendChild(texto("p", "Faixas: " + disco.fx.slice(0, 14).join("; ") +
          (disco.fx.length > 14 ? "…" : ""), "faixas"));
      }
      if (disco.origem === "ao vivo") {
        corpo.appendChild(texto("p", "Ao vivo do Discogs" + (disco.pais ? " · " + disco.pais : ""), "tecnico"));
      }
      cartao.appendChild(lombada);
      cartao.appendChild(corpo);
      ficha.appendChild(cartao);
      // Piso suspeito (Poor entre muitas cópias) não entra no campo: vale só o que eu digitar.
      $("ref").value = disco.ref && !O.pisoSuspeito(disco.ref, disco.nv, dados.config) ? disco.ref : "";
    }
    $("preco").value = "";
    $("lembrete-compra").hidden = true;
    formDoPlano = false;
    $("promo").checked = false;
    $("estado").value = "VG+";
    desenharConferir();
    desenharAntes();
    prepararOuvi();
    prepararImportar();
    lembrarGarimpo(atual);
    (atual.manual ? $("m-artista") : $("preco")).focus();
    avaliar();
  }

  // O preço de referência é o anúncio mais barato do Discogs: quase sempre a cópia pior (sem capa,
  // riscada) ou de fora. Serve de piso, não de preço de um disco bom.
  function referencia(disco) {
    if (O.pisoSuspeito(disco.ref, disco.nv, dados.config)) {
      return "Discogs: o mais barato de " + disco.nv + " à venda é " + O.reais(disco.ref) +
        (disco.ref_data ? " (" + disco.ref_data + ")" : "") + ", provavelmente Poor ou sem capa. Não serve de preço: confira com sinal.";
    }
    var quantos = disco.nv > 1 ? "o mais barato de " + disco.nv + " à venda" : "o único à venda";
    return "Discogs: " + O.reais(disco.ref) + ", " + quantos +
      (disco.ref_data ? " (" + disco.ref_data + ")" : "") +
      ". É o piso, quase sempre a cópia pior; um disco bom costuma valer mais.";
  }

  // Cópia VG+ ou melhor em loja brasileira do Discogs (orfeu-lojas), só quando destoa do piso.
  // É o preço pedido pela loja, não o pago: aviso, não referência.
  function copiaBoa(disco) {
    var copias = disco.brn > 1 ? disco.brn + " cópias VG+ ou melhor" : "cópia VG+ ou melhor";
    return "Loja brasileira no Discogs: " + copias + " a partir de " + O.reais(disco.br) +
      " (" + disco.brl + (dados.lojas_data ? ", " + dados.lojas_data : "") + "). Preço pedido, não pago.";
  }

  // Busca já preenchida no Discogs, Enjoei e Mercado Livre, para conferir com sinal.
  function desenharConferir() {
    var p = $("conferir");
    p.innerHTML = "";
    var artista = atual && atual.manual ? $("m-artista").value : (atual ? atual.a : "");
    var titulo = atual && atual.manual ? $("m-titulo").value : (atual ? atual.t : "");
    var termo = [artista, titulo].filter(Boolean).join(" ").trim();
    if (!termo) return;
    var q = encodeURIComponent(termo + " vinil");
    var links = [
      ["Discogs", atual.discogs ? "https://www.discogs.com/release/" + atual.discogs
        : "https://www.discogs.com/search/?type=all&q=" + encodeURIComponent(termo)],
      ["Enjoei", "https://www.enjoei.com.br/s?q=" + q],
      ["Mercado Livre", "https://lista.mercadolivre.com.br/" + q],
    ];
    p.appendChild(document.createTextNode("Conferir preços (com sinal): "));
    links.forEach(function (l, i) {
      if (i) p.appendChild(document.createTextNode(" · "));
      var a = texto("a", l[0]);
      a.href = l[1];
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      p.appendChild(a);
    });
  }

  // Ficha "antes de comprar" (orfeu-ficha): pontos curtos, resumo e as fontes que o modelo leu.
  // Cada ponto leva o número das fontes que cita; os links ficam na lista de fontes, embaixo.
  function desenharAntes() {
    var lugar = $("antes");
    lugar.innerHTML = "";
    var f = null;
    if (atual && !atual.manual && dados.fichas) {
      var ka = atual.ka !== undefined ? atual.ka : O.chave(atual.a, true);
      var kt = atual.kt !== undefined ? atual.kt : O.chave(atual.t);
      f = dados.fichas[ka + "|" + kt] || null;
    }
    lugar.hidden = !f;
    if (!f) return;
    var notas = function (el, fontes) {
      fontes.forEach(function (n) {
        var s = texto("span", String(n), "nota");
        s.title = f.f[n - 1].n;
        el.appendChild(s);
      });
    };
    var titulo = texto("p", null, "secao");
    titulo.appendChild(texto("span", "Ficha", "secao-n"));
    titulo.appendChild(document.createTextNode("Antes de comprar"));
    lugar.appendChild(titulo);
    if (f.s.length) {
      var ol = texto("ol", null, "pontos");
      f.s.forEach(function (p, i) {
        var li = texto("li");
        li.appendChild(texto("span", "A" + (i + 1), "codigo"));
        var corpo = texto("span", p.t);
        notas(corpo, p.f);
        li.appendChild(corpo);
        ol.appendChild(li);
      });
      lugar.appendChild(ol);
    }
    if (f.r.length) {
      var sobre = texto("p", null, "sobre");
      sobre.appendChild(texto("b", "Sobre o disco."));
      f.r.forEach(function (p) {
        sobre.appendChild(document.createTextNode(" " + p.t));
        notas(sobre, p.f);
      });
      lugar.appendChild(sobre);
    }
    var fontes = texto("ol", null, "fontes");
    f.f.forEach(function (fonte, i) {
      var li = texto("li");
      li.appendChild(texto("b", String(i + 1)));
      var a = texto("a", fonte.n + " ↗");
      a.href = fonte.u;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      li.appendChild(a);
      fontes.appendChild(li);
    });
    lugar.appendChild(fontes);
    lugar.appendChild(texto("p", "Escrito pelo " + f.m + " só com essas fontes · " + f.d, "tecnico assinatura"));
  }

  function numero(id) {
    var v = parseFloat(String($(id).value).replace(",", "."));
    return isNaN(v) ? null : v;
  }

  function avaliar() {
    var saida = $("veredito");
    saida.innerHTML = "";
    ultimo = null;
    $("comprei").hidden = true;
    if (!atual || !base) { desenharLembrete(); return; }
    var etiqueta = numero("preco");
    if (etiqueta === null) {
      saida.appendChild(texto("p", "Digite o preço da etiqueta.", "vazio"));
      // Já mostra por que o disco interessa (ou não), antes do preço.
      var previa = atual.manual
        ? { artista: $("m-artista").value, titulo: $("m-titulo").value, preco: 0 }
        : Object.assign({ artista: atual.a, titulo: atual.t, preco: 0 }, atual);
      if (previa.artista || previa.titulo) desenharRazoes(saida, O.avaliar(previa, base, dados.config).razoes);
      desenharLembrete();
      return;
    }
    var config = Object.assign({}, dados.config);
    var orcamento = parseFloat(guardado("orcamento"));
    if (!isNaN(orcamento) && orcamento > 0) config.orcamento_mes = orcamento;
    var preco = O.precoComDesconto(etiqueta, config, $("pix").checked);
    var disco = atual.manual
      ? { artista: $("m-artista").value, titulo: $("m-titulo").value }
      : Object.assign({ artista: atual.a, titulo: atual.t }, atual);
    disco.preco = preco;
    disco.ref = numero("ref");
    // Campo vazio num disco de piso suspeito: o veredito recebe o piso e diz por que não o usa.
    if (disco.ref === null && !atual.manual && O.pisoSuspeito(atual.ref, atual.nv, config)) disco.ref = atual.ref;
    disco.estado = $("estado").value;
    disco.promo = $("promo").checked;
    if (!atual.manual && disco.ref !== atual.ref) { delete disco.ref_data; delete disco.nv; }

    var v = O.avaliar(disco, base, config);
    ultimo = { disco: disco, v: v, etiqueta: etiqueta };
    $("comprei").hidden = !(disco.artista && disco.titulo);
    desenharLembrete();
    var classe = "v-" + O.chave(v.nome).replace(/ /g, "-");
    // Etiqueta cheia na cor do veredito + placa com o número que decide (teto ou aposta).
    var bloco = texto("div", null, "veredito " + classe);
    bloco.appendChild(texto("strong", v.nome, "etiqueta"));
    var placa = texto("div", null, "placa");
    var decide = v.teto !== null ? ["Teto", v.teto] : ["Aposta até", v.aposta];
    placa.appendChild(texto("span", O.reais(preco) + " · " + decide[0], "tecnico"));
    placa.appendChild(texto("span", O.reais(decide[1]), "valor"));
    bloco.appendChild(placa);
    saida.appendChild(bloco);
    saida.appendChild(texto("p", v.motivo, "motivo"));

    var numeros = [];
    if (preco !== etiqueta) numeros.push("etiqueta " + O.reais(etiqueta) + " → pix " + O.reais(preco));
    if (v.em_casa) numeros.push("em casa ~" + O.reais(v.em_casa));
    numeros.push("aposta até " + O.reais(v.aposta));
    saida.appendChild(texto("p", numeros.join(" · "), "numeros tecnico"));

    desenharRazoes(saida, v.razoes);
    if (v.avisos.length) {
      var av = texto("ul", null, "avisos");
      v.avisos.forEach(function (a) { av.appendChild(texto("li", a)); });
      saida.appendChild(av);
    }
  }

  function desenharRazoes(saida, razoes) {
    if (razoes.length) {
      var ul = texto("ul", null, "razoes");
      razoes.forEach(function (r, i) {
        var li = texto("li");
        var fraca = r.forca !== "forte";
        li.appendChild(texto("span", "R" + (i + 1), "codigo" + (fraca ? " fraca" : "")));
        var corpo = texto("span");
        corpo.appendChild(texto("b", r.nome + (fraca ? " (fraca)" : ""), fraca ? "fraca" : ""));
        corpo.appendChild(document.createTextNode(" " + r.texto));
        corpo.appendChild(texto("small", r.fonte));
        li.appendChild(corpo);
        ul.appendChild(li);
      });
      saida.appendChild(ul);
    }
  }

  // "Comprei": abre a issue "Novo disco" já preenchida no repositório privado e guarda a compra
  // no aparelho (sem sinal, ela espera na lista "Compras deste aparelho").
  function urlCadastro(u) {
    var d = u.disco, v = u.v;
    var campos = {
      template: "novo-disco.yml",
      title: "Novo disco: " + d.artista + " – " + d.titulo,
      artista: d.artista,
      titulo: d.titulo,
      etiqueta: String(u.etiqueta).replace(".", ","),
      pagamento: $("pix").checked ? "pix" : "dinheiro",
      estado_disco: d.estado || "",
      discogs: d.discogs ? String(d.discogs) : "",
      veredito: v.nome,
      teto: v.teto !== null ? String(v.teto).replace(".", ",") : "",
      razoes: v.razoes.map(function (r) { return r.nome + (r.forca === "forte" ? "" : " (fraca)"); }).join(", "),
    };
    return REPOSITORIO + "/issues/new?" + Object.keys(campos)
      .filter(function (k) { return campos[k]; })
      .map(function (k) { return k + "=" + encodeURIComponent(campos[k]); })
      .join("&");
  }

  function compras() {
    try { return JSON.parse(guardado("compras") || "[]"); } catch (e) { return []; }
  }

  function guardarCompras(lista) {
    guardado("compras", lista.length ? JSON.stringify(lista) : null);
    desenharCompras();
  }

  function desenharCompras() {
    var lista = compras();
    var ul = $("compras");
    ul.innerHTML = "";
    $("compras-n").textContent = lista.length ? String(lista.length) : "";
    if (!lista.length) {
      ul.appendChild(texto("li", "Nenhuma compra guardada.", "vazio"));
      return;
    }
    lista.forEach(function (c, i) {
      var li = texto("li");
      li.appendChild(texto("span", c.quando + " · " + c.rotulo));
      var enviar = texto("a", c.plano ? "Enviar" : "Cadastrar");
      enviar.href = c.url;
      enviar.target = "_blank";
      enviar.rel = "noopener";
      var apagar = texto("button", "Feito");
      apagar.type = "button";
      apagar.setAttribute("aria-label", "Tirar da lista: " + c.rotulo);
      apagar.addEventListener("click", function () {
        var nova = compras();
        nova.splice(i, 1);
        guardarCompras(nova);
      });
      li.appendChild(enviar);
      li.appendChild(apagar);
      ul.appendChild(li);
    });
  }


  // ---- O plano de compras (dados.plano + o que só este aparelho sabe): um guia, não uma regra. ----
  // O lembrete aparece no disco aberto e depois do "Comprei". Mudar o plano vale na hora aqui e
  // abre a issue "Plano", que grava em dados/plano.yaml (sem sinal, espera em "Compras e plano").
  var plano = new O.Plano(null, null);
  var formDoPlano = false; // o formulário aberto dentro do lembrete

  function planoLocal() {
    try { return JSON.parse(guardado("plano") || "{}"); } catch (e) { return {}; }
  }
  function guardarPlano(local) {
    guardado("plano", Object.keys(local).length ? JSON.stringify(local) : null);
    plano = new O.Plano(dados.plano, local);
    desenharLinhaDoPlano(!q.value.trim() && $("avaliacao").hidden);
  }
  function mesAtual() { return isoDia(new Date()).slice(0, 7); }
  function prepararPlano() {
    guardarPlano(O.conciliarPlano(dados.plano, planoLocal()));
    if (dados.plano && dados.plano.ano) {
      $("plano-relatorio").href = REPOSITORIO + "/blob/main/relatorios/plano-" + dados.plano.ano + ".md";
    }
  }
  // O disco (do catálogo ou ao vivo) está no plano, e ainda por comprar?
  function discoNoPlano(d) {
    var p = plano.achar(d.a, d.t, d.discogs, d.pr);
    return p && p.s !== "comprado" ? p : null;
  }
  function discoAberto() {
    if (!atual) return null;
    return atual.manual
      ? { artista: $("m-artista").value.trim(), titulo: $("m-titulo").value.trim() }
      : { artista: atual.a, titulo: atual.t, discogs: atual.discogs, pr: atual.pr, nao_oficial: atual.nao_oficial };
  }

  // Uma linha no Garimpo: o que o plano pensou para o mês. Tocar abre Alvos › Plano.
  function desenharLinhaDoPlano(livre) {
    var linha = $("plano-linha");
    var proximo = dados ? plano.proximo(mesAtual()) : "";
    linha.hidden = !livre || !proximo;
    linha.textContent = "Plano de " + plano.ano + ": " + proximo.charAt(0).toLowerCase() + proximo.slice(1).replace(/\.$/, "") + " →";
  }
  $("plano-linha").addEventListener("click", function () {
    marcar("alvos-grupo", "plano");
    desenharAlvos();
  });

  function blocoLembrete(lugar, l) {
    lugar.innerHTML = "";
    lugar.hidden = !l;
    if (!l) return;
    lugar.className = "lembrete" + (l.tipo ? " l-" + l.tipo : "");
    lugar.appendChild(texto("b", l.titulo));
    if (l.texto) lugar.appendChild(texto("p", l.texto));
  }
  function desenharLembrete() {
    var lugar = $("lembrete");
    var d = dados && discoAberto();
    if (!d || !d.artista || !d.titulo || tenhoAberto(d)) { lugar.hidden = true; return; }
    var preco = ultimo ? ultimo.disco.preco : null;
    var l = O.lembrete(plano, d, preco, {
      mes: mesAtual(), barato: dados.config.aposta.maximo_reconhecido, veredito: ultimo ? ultimo.v.nome : "",
    });
    if (formDoPlano && !lugar.hidden) {
      // Digitar o preço não fecha o formulário: só o texto muda.
      if (l) { lugar.querySelector("b").textContent = l.titulo; lugar.querySelector("p").textContent = l.texto; }
      return;
    }
    blocoLembrete(lugar, l);
    var item = plano.achar(d.artista, d.titulo, d.discogs, d.pr);
    if (item && item.s === "comprado") item = null;
    if (!l && !(dados.plano && dados.plano.ano)) return;
    lugar.hidden = false;
    var abrirForm = texto("button", item ? "Mudar no plano" : "Pôr no plano", "lembrete-acao");
    abrirForm.type = "button";
    abrirForm.addEventListener("click", function () {
      formDoPlano = true;
      abrirForm.remove();
      lugar.appendChild(formPlano(item, d, function () {
        formDoPlano = false;
        desenharLembrete();
      }));
    });
    lugar.appendChild(abrirForm);
  }
  function tenhoAberto(d) {
    return !!base.posse(O.chave(d.artista, true), O.chave(d.titulo), d.discogs, d.pr || []).tenho;
  }

  // O formulário de mudança, na aba Plano e no disco aberto. `item`: o do plano, ou null (disco
  // novo, `d`, que pode entrar no lugar de outro).
  var contadorForm = 0;
  function formPlano(item, d, pronto) {
    var n = ++contadorForm;
    var form = texto("div", null, "plano-form");
    var campo = function (rotulo, el, id) {
      var r = texto("label", rotulo, "rotulo");
      el.id = id + "-" + n;
      r.htmlFor = el.id;
      form.appendChild(r);
      form.appendChild(el);
      return el;
    };
    var mes = texto("select", null, "campo");
    var opcao = function (sel, valor, nome) { var o = texto("option", nome); o.value = valor; sel.appendChild(o); };
    opcao(mes, "", "Sem data");
    if (item && item.quando && item.quando.slice(0, 4) !== String(plano.ano)) opcao(mes, item.quando, plano.nomeMes(item.quando));
    O.MESES.forEach(function (nome, i) { opcao(mes, plano.ano + "-" + doisDig(i + 1), nome); });
    mes.value = (item && item.quando) || "";
    campo("Quando", mes, "plano-mes");
    var ate = texto("input", null, "campo");
    ate.type = "text";
    ate.inputMode = "decimal";
    ate.autocomplete = "off";
    ate.placeholder = "R$";
    ate.value = item && item.ate ? String(item.ate).replace(".", ",") : "";
    campo("Pague até", ate, "plano-ate");
    var lugarDe = null;
    if (!item) {
      lugarDe = texto("select", null, "campo");
      opcao(lugarDe, "", "Ninguém: entra a mais");
      plano.abertos().forEach(function (p) { opcao(lugarDe, p.k, p.t); });
      campo("No lugar de", lugarDe, "plano-lugar");
    }
    var botao = function (nome, classe, acao) {
      var b = texto("button", nome, "botao" + (classe ? " " + classe : ""));
      b.type = "button";
      b.addEventListener("click", acao);
      form.appendChild(b);
    };
    botao(item ? "Guardar mudança" : "Pôr no plano", "botao-principal", function () {
      var limite = O.lerPreco(ate.value);
      if (ate.value.trim() && !limite) { ate.focus(); return; }
      var sai = lugarDe && lugarDe.value ? plano.discos.filter(function (p) { return p.k === lugarDe.value; })[0] : null;
      mudarPlano({
        mudanca: item && item.s === "quero" ? "Mudar mês ou limite" : "Pôr no plano",
        itens: [item || { a: d.artista, t: d.titulo, ed: d.discogs ? [d.discogs] : [], novo: true }],
        // No lugar de outro e sem mês escolhido: fica com o mês dele.
        quando: mes.value || (sai && sai.quando) || null, ate: limite, sai: sai,
      });
      pronto();
    });
    if (item) {
      if (item.s === "quero") botao("Deixar para depois", "", function () { mudarPlano({ mudanca: "Deixar para depois", itens: [item] }); pronto(); });
      if (item.s !== "comprado") botao("Já comprei", "", function () { mudarPlano({ mudanca: "Já comprei", itens: [item] }); pronto(); });
      botao("Tirar do plano", "", function () { mudarPlano({ mudanca: "Tirar do plano", itens: [item] }); pronto(); });
    }
    return form;
  }

  // Uma mudança: vale já neste aparelho, e a issue "Plano" leva para o repositório.
  var SITUACAO = { "Pôr no plano": "quero", "Mudar mês ou limite": "quero", "Deixar para depois": "depois",
    "Já comprei": "comprado", "Tirar do plano": "fora" };
  function anotarNoAparelho(m) {
    var local = planoLocal();
    m.itens.forEach(function (i) {
      var k = i.k || O.chave(i.a, true) + "|" + O.chave(i.t);
      var l = Object.assign({}, local[k] || {}, { s: SITUACAO[m.mudanca] });
      if (i.novo) { l.a = i.a; l.t = i.t; l.ed = i.ed; }
      if ("quando" in m) l.quando = m.quando;
      if (m.mudanca === "Deixar para depois") l.quando = null;
      if (m.ate) l.ate = m.ate;
      local[k] = l;
    });
    if (m.sai) local[m.sai.k] = Object.assign({}, local[m.sai.k] || {}, { s: "fora" });
    guardarPlano(O.conciliarPlano(dados.plano, local));
  }
  function mudarPlano(m) {
    anotarNoAparelho(m);
    var nomes = m.itens.map(function (i) { return i.a + " – " + i.t; });
    var url = urlPlano(m, nomes);
    var lista = compras();
    lista.unshift({ quando: new Date().toLocaleDateString("pt-BR"), rotulo: m.mudanca + ": " + nomes.join(", "), url: url, plano: true });
    guardarCompras(lista);
    desenharAlvos();
    window.open(url, "_blank", "noopener");
  }
  function urlPlano(m, nomes) {
    var campos = {
      template: "plano.yml",
      title: "Plano: " + m.mudanca.toLowerCase() + ", " + nomes.join(", "),
      mudanca: m.mudanca,
      discos: nomes.join("\n"),
      quando: "quando" in m ? m.quando || "sem data" : "",
      pague_ate: m.ate ? String(m.ate).replace(".", ",") : "",
      no_lugar_de: m.sai ? m.sai.a + " – " + m.sai.t : "",
      discogs: m.itens[0].novo && m.itens[0].ed.length ? String(m.itens[0].ed[0]) : "",
    };
    return REPOSITORIO + "/issues/new?" + Object.keys(campos)
      .filter(function (k) { return campos[k]; })
      .map(function (k) { return k + "=" + encodeURIComponent(campos[k]); })
      .join("&");
  }

  // "Comprei": o disco do plano fica como comprado, e o lembrete diz o que a compra muda.
  function lembrarDaCompra(u) {
    var d = u.disco;
    if (!plano.discos.length) return;
    var item = plano.achar(d.artista, d.titulo, d.discogs, d.pr);
    if (item && item.s === "comprado") return; // já contei esta compra (tocou duas vezes)
    if (item) anotarNoAparelho({ mudanca: "Já comprei", itens: [item] });
    var l = O.aposCompra(plano, item, d.preco, { mes: mesAtual(), barato: dados.config.aposta.maximo_reconhecido });
    var lugar = $("lembrete-compra");
    blocoLembrete(lugar, l);
    $("lembrete").hidden = true;
    if (l.mover) {
      var b = texto("button", l.mover.para ? "Passar para " + plano.nomeMes(l.mover.para) : "Deixar sem data", "lembrete-acao");
      b.type = "button";
      b.addEventListener("click", function () {
        var itens = plano.doMes(mesAtual());
        mudarPlano(l.mover.para
          ? { mudanca: "Mudar mês ou limite", itens: itens, quando: l.mover.para }
          : { mudanca: "Deixar para depois", itens: itens });
        blocoLembrete(lugar, { titulo: "Feito!", texto: "O plano já mudou aqui. Falta só enviar o formulário que abriu." });
      });
      lugar.appendChild(b);
    }
    desenharAlvos();
  }

  // Alvos › Plano: cada disco abre a ficha; "Mudar" abre o formulário ali mesmo.
  function itemPlano(p) {
    var li = texto("li", null, "plano-item");
    var botao = texto("button");
    botao.type = "button";
    botao.appendChild(texto("span", p.t, "titulo"));
    botao.appendChild(texto("span", p.a, "artista"));
    var linha = texto("span", [p.s === "comprado" ? "" : p.quando ? plano.nomeMes(p.quando) : "sem data",
      p.ate ? "até " + O.curto(p.ate) : ""].filter(Boolean).join(" · "), "tecnico");
    if (p.s === "comprado") linha.appendChild(texto("span", "Comprado", "selo-fora"));
    if (p.s === "depois") linha.appendChild(texto("span", "Para depois", "selo-fora"));
    botao.appendChild(linha);
    botao.addEventListener("click", function () {
      var d = p.ed.map(function (i) { return discoPorDiscogs[i]; }).filter(Boolean)[0] ||
        dados.discos.filter(function (x) { return x.ka === p.ka && x.kt === p.kt; })[0] ||
        { a: p.a, t: p.t, ka: p.ka, kt: p.kt, origem: "plano" };
      if (location.hash) { history.pushState(null, "", location.pathname + location.search); mostrarAba(); }
      abrir(d);
    });
    li.appendChild(botao);
    var mudar = texto("button", "Mudar", "plano-mudar");
    mudar.type = "button";
    mudar.setAttribute("aria-label", "Mudar no plano: " + p.t);
    mudar.setAttribute("aria-expanded", "false");
    mudar.addEventListener("click", function () {
      var aberto = li.querySelector(".plano-form");
      if (aberto) aberto.remove();
      else li.appendChild(formPlano(p, null, function () {}));
      mudar.setAttribute("aria-expanded", String(!aberto));
    });
    li.appendChild(mudar);
    return li;
  }
  function desenharAbaPlano(lista) {
    var abertos = plano.abertos();
    var resto = function (s) { return plano.discos.filter(function (p) { return p.s === s; }); };
    abertos.concat(resto("depois"), resto("comprado")).forEach(function (p) { lista.appendChild(itemPlano(p)); });
    if (document.activeElement !== $("plano-texto")) $("plano-texto").value = O.textoDoPlano(plano);
    $("plano-privado").open = $("plano-privado").open || (abertos.length > 0 && !plano.discos.some(function (p) { return p.ate || p.quando; }));
    var comprados = resto("comprado").length;
    return "Um guia, não uma regra: mude quando quiser. " + (abertos.length === 1 ? "Falta 1 disco" : "Faltam " + abertos.length + " discos") +
      (comprados ? ", e " + comprados + (comprados === 1 ? " já veio" : " já vieram") : "") +
      ". Para trocar ou pôr outro, busque o disco no Garimpo e toque em \"Pôr no plano\".";
  }
  $("plano-guardar").addEventListener("click", function () {
    var r = O.lerTextoDoPlano($("plano-texto").value);
    var local = planoLocal(), n = 0;
    plano.discos.forEach(function (p) {
      var lido = r.itens[p.k];
      if (!lido) return;
      local[p.k] = Object.assign({}, local[p.k] || {}, lido);
      n++;
    });
    guardarPlano(local);
    desenharAlvos();
    $("plano-guardado").textContent = (n === 1 ? "1 disco guardado" : n + " discos guardados") + " neste aparelho." +
      (r.erros.length ? " Não entendi: " + r.erros.join("; ") + "." : "");
  });

  // ---- Ouvi: manda ao Last.fm e ao ListenBrainz o que tocou na vitrola (issue "Ouvi"). ----
  // A: no disco que eu tenho, o bloco "Ouvi". B: a sessão de escuta, vários discos em fila,
  // cada um começando quando o anterior acaba. A conta usa as faixas por lado do Discogs
  // (dados.colecao_discos); o horário fino sai no servidor, com a duração de cada faixa.
  var SEM_LADOS_MIN = 40; // disco sem contagem: estimativa até o servidor contar
  var meuDisco = null;

  function doisDig(n) { return (n < 10 ? "0" : "") + n; }
  function isoDia(d) { return d.getFullYear() + "-" + doisDig(d.getMonth() + 1) + "-" + doisDig(d.getDate()); }
  function diaDe(quando) {
    var d = new Date();
    if (quando === "ontem") d.setDate(d.getDate() - 1);
    return isoDia(d);
  }
  function minutosDe(hhmm) {
    var p = /^(\d{1,2}):(\d{2})$/.exec(hhmm || "");
    return p ? parseInt(p[1], 10) * 60 + parseInt(p[2], 10) : null;
  }
  function hhmm(min) {
    min = ((min % 1440) + 1440) % 1440;
    return doisDig(Math.floor(min / 60)) + ":" + doisDig(min % 60);
  }
  function radio(nome) {
    var marcado = document.querySelector('input[name="' + nome + '"]:checked');
    return marcado ? marcado.value : "";
  }
  function marcar(nome, valor) {
    var alvo = document.querySelector('input[name="' + nome + '"][value="' + valor + '"]');
    if (alvo) alvo.checked = true;
  }

  // Quantas faixas e quantos minutos (estimados) tem o que tocou.
  function tamanho(disco, lado) {
    var l = disco.l;
    if (!l) return { faixas: null, min: lado ? Math.round(SEM_LADOS_MIN / 2) : SEM_LADOS_MIN };
    var total = Object.keys(l).reduce(function (s, k) { return k === "min" ? s : s + l[k]; }, 0);
    if (!lado) return { faixas: total, min: l.min };
    var n = l[lado] || 0;
    return { faixas: n, min: total ? Math.round(l.min * n / total) : 0 };
  }
  function nomeLado(lado) { return lado ? "lado " + lado : "inteiro"; }
  function linhaIssue(disco, lado) {
    return disco.d + " · " + nomeLado(lado) + " · " + (disco.a ? disco.a + " – " : "") + disco.t;
  }
  function urlOuvi(dia, hora, itens) {
    var titulo = itens.length === 1
      ? "Ouvi: " + itens[0].disco.a + " – " + itens[0].disco.t
      : "Ouvi: " + itens.length + " discos em " + dia.split("-").reverse().slice(0, 2).join("/");
    var campos = {
      template: "ouvi.yml",
      title: titulo,
      dia: dia,
      hora: hora,
      discos: itens.map(function (i) { return linhaIssue(i.disco, i.lado); }).join("\n"),
    };
    return REPOSITORIO + "/issues/new?" + Object.keys(campos)
      .map(function (k) { return k + "=" + encodeURIComponent(campos[k]); })
      .join("&");
  }
  function minhaCopia(disco) {
    if (!dados || !dados.colecao_discos || !disco || disco.manual) return null;
    var k = O.chave(disco.a, true) + "|" + O.chave(disco.t);
    var minhas = dados.colecao_discos.filter(function (c) { return c.k === k; });
    var mesma = minhas.filter(function (c) {
      return c.d === disco.discogs || (disco.pr || []).indexOf(c.d) >= 0;
    });
    return mesma[0] || minhas[0] || null;
  }
  function resumoTexto(lugar, linhas, nota) {
    lugar.innerHTML = "";
    linhas.forEach(function (l, i) {
      var p = texto("p");
      if (i === 0) p.appendChild(texto("b", l));
      else p.textContent = l;
      lugar.appendChild(p);
    });
    if (nota) lugar.appendChild(texto("p", nota, "tecnico"));
  }

  // A: bloco "Ouvi" na tela do disco.
  // Disco que não é meu (casa de amigos): o Ouvi vale para qualquer disco com edição no Discogs.
  function discoDeFora(disco) {
    if (!disco || disco.manual || !disco.discogs) return null;
    return { d: disco.discogs, a: disco.a, t: disco.t, ano: disco.ano, fora: true };
  }
  function prepararOuvi() {
    meuDisco = minhaCopia(atual) || discoDeFora(atual);
    $("ouvi").hidden = !meuDisco;
    $("ouvi-fora").hidden = !(meuDisco && meuDisco.fora);
    if (!meuDisco) return;
    marcar("ouvi-lado", "");
    marcar("ouvi-quando", "agora");
    $("ouvi-fila").textContent = "+ Pôr na sessão de escuta";
    desenharOuvi();
  }
  function planoOuvi() {
    var lado = radio("ouvi-lado");
    var quando = radio("ouvi-quando");
    var t = tamanho(meuDisco, lado);
    var agora = new Date();
    var inicio, dia;
    if (quando === "agora") {
      // Acabou agora: começou há a duração do que tocou.
      var comeco = new Date(agora.getTime() - t.min * 60000);
      inicio = comeco.getHours() * 60 + comeco.getMinutes();
      dia = isoDia(comeco);
    } else {
      inicio = minutosDe($("ouvi-hora").value);
      dia = diaDe(quando);
    }
    return { lado: lado, quando: quando, t: t, inicio: inicio, dia: dia };
  }
  function desenharOuvi() {
    if (!meuDisco) return;
    var p = planoOuvi();
    var campo = $("ouvi-hora");
    campo.disabled = p.quando === "agora";
    if (p.quando === "agora") campo.value = p.inicio === null ? "" : hhmm(p.inicio);
    var botao = $("ouvi-enviar");
    if (p.inicio === null) {
      resumoTexto($("ouvi-resumo"), ["Digite a hora em que começou."]);
      botao.disabled = true;
      return;
    }
    botao.disabled = false;
    var faixas = p.t.faixas === null ? "As faixas" : p.t.faixas + " faixas";
    var dia = p.quando === "ontem" ? "Ontem" : "Hoje";
    resumoTexto($("ouvi-resumo"), [
      faixas + " (" + nomeLado(p.lado) + ").",
      dia + ", das " + hhmm(p.inicio) + " às " + hhmm(p.inicio + p.t.min) + ", mais ou menos.",
    ], p.t.faixas === null
      ? "O Orfeu conta as faixas no Discogs ao enviar."
      : "O horário exato sai da duração de cada faixa no Discogs (4 min onde falta).");
    botao.textContent = p.t.faixas === null ? "Ouvi · enviar" : "Ouvi · enviar " + p.t.faixas + " faixas";
  }
  $("ouvi").addEventListener("change", desenharOuvi);
  $("ouvi-hora").addEventListener("input", desenharOuvi);
  $("ouvi-enviar").addEventListener("click", function () {
    var p = planoOuvi();
    if (!meuDisco || p.inicio === null) return;
    lembrar(meuDisco);
    window.open(urlOuvi(p.dia, hhmm(p.inicio), [{ disco: meuDisco, lado: p.lado }]), "_blank", "noopener");
  });
  $("ouvi-fila").addEventListener("click", function () {
    if (!meuDisco) return;
    var s = sessao();
    s.itens.push(itemDaSessao(meuDisco, radio("ouvi-lado")));
    lembrar(meuDisco);
    guardarSessao(s);
    $("ouvi-fila").textContent = "Na sessão (" + s.itens.length + ")";
  });

  // B: sessão de escuta, guardada no aparelho até ser enviada.
  function sessao() {
    var s = null;
    try { s = JSON.parse(guardado("sessao") || "null"); } catch (e) { s = null; }
    return s && s.itens ? s : { dia: diaDe("hoje"), hora: "", itens: [] };
  }
  function guardarSessao(s) {
    guardado("sessao", s.itens.length || s.hora ? JSON.stringify(s) : null);
    desenharSessao();
  }
  // O disco de um item da sessão: da coleção; senão do catálogo ou do que o item guardou (de fora).
  var catalogoPorId = {};
  function discoPorId(d, item) {
    var achados = (dados && dados.colecao_discos || []).filter(function (c) { return c.d === d; });
    if (achados[0]) return achados[0];
    var c = catalogoPorId[d];
    if (c) return { d: d, a: c.a, t: c.t, ano: c.ano, fora: true };
    if (item) return { d: d, a: item.a || "", t: item.t || "Disco " + d + " do Discogs", fora: true };
    return null;
  }
  function itemDaSessao(disco, lado) {
    var item = { d: disco.d, lado: lado || "" };
    if (disco.fora) { item.a = disco.a; item.t = disco.t; }
    return item;
  }
  // Os últimos discos postos na sessão ou enviados (meus e de fora), só neste aparelho.
  function recentes() {
    try { return JSON.parse(guardado("ouvi_recentes") || "[]"); } catch (e) { return []; }
  }
  function lembrar(disco) {
    var lista = recentes().filter(function (r) { return r.d !== disco.d; });
    lista.unshift({ d: disco.d, a: disco.a, t: disco.t, fora: !!disco.fora });
    guardado("ouvi_recentes", JSON.stringify(lista.slice(0, 8)));
  }
  function desenharSessao() {
    var s = sessao();
    var ontem = diaDe("ontem");
    marcar("sessao-quando", s.dia === ontem ? "ontem" : "hoje");
    if (document.activeElement !== $("sessao-hora")) $("sessao-hora").value = s.hora || "";
    $("sessao-n").textContent = s.itens.length ? String(s.itens.length) : "";
    var fila = $("sessao-fila");
    fila.innerHTML = "";
    var t = minutosDe(s.hora);
    var total = 0, conhecido = true;
    s.itens.forEach(function (item, i) {
      var disco = discoPorId(item.d, item);
      if (!disco) return;
      var tam = tamanho(disco, item.lado);
      if (tam.faixas === null) conhecido = false; else total += tam.faixas;
      var li = texto("li");
      var topo = texto("div", null, "fila-topo");
      topo.appendChild(texto("span", t === null ? "--:--" : hhmm(t), "hora"));
      topo.appendChild(texto("span", disco.t, "titulo"));
      if (disco.fora) topo.appendChild(texto("span", "Não é meu", "selo-fora"));
      var tirar = texto("button", "Tirar", "tirar");
      tirar.type = "button";
      tirar.setAttribute("aria-label", "Tirar da sessão: " + disco.t);
      tirar.addEventListener("click", function () {
        var nova = sessao();
        nova.itens.splice(i, 1);
        guardarSessao(nova);
      });
      topo.appendChild(tirar);
      li.appendChild(topo);
      var fim = t === null ? "" : ", até " + hhmm(t + tam.min);
      li.appendChild(texto("p", disco.a + " · " + (tam.faixas === null ? "faixas a contar" : tam.faixas + " faixas") + fim, "tecnico"));
      var seg = texto("fieldset", null, "segmentos");
      var leg = texto("legend", "O que tocou: " + disco.t, "visualmente-oculto");
      seg.appendChild(leg);
      [["", "Inteiro"], ["A", "Lado A"], ["B", "Lado B"]].forEach(function (op) {
        var rotulo = texto("label");
        var entrada = document.createElement("input");
        entrada.type = "radio";
        entrada.name = "sessao-lado-" + i;
        entrada.value = op[0];
        entrada.checked = item.lado === op[0];
        entrada.addEventListener("change", function () {
          var nova = sessao();
          nova.itens[i].lado = op[0];
          guardarSessao(nova);
        });
        rotulo.appendChild(entrada);
        rotulo.appendChild(texto("span", op[1]));
        seg.appendChild(rotulo);
      });
      li.appendChild(seg);
      fila.appendChild(li);
      if (t !== null) t += tam.min;
    });
    var enviar = $("sessao-enviar");
    var limpar = $("sessao-limpar");
    limpar.hidden = !s.itens.length;
    var resumo = $("sessao-resumo");
    if (!s.itens.length) {
      resumo.innerHTML = "";
      enviar.hidden = true;
      return;
    }
    enviar.hidden = false;
    enviar.disabled = minutosDe(s.hora) === null;
    var quantas = conhecido ? total + " faixas" : "As faixas";
    var linhas = [quantas + " em " + s.itens.length + (s.itens.length === 1 ? " disco." : " discos.")];
    linhas.push(minutosDe(s.hora) === null
      ? "Digite a hora em que o primeiro começou."
      : "Das " + s.hora + " às " + hhmm(t) + ", mais ou menos.");
    resumoTexto(resumo, linhas, "O horário exato sai da duração de cada faixa no Discogs (4 min onde falta).");
    enviar.textContent = conhecido ? "Enviar " + total + " faixas" : "Enviar";
  }
  function prepararSessao() {
    dados.discos.forEach(function (d) { if (d.discogs) catalogoPorId[d.discogs] = d; });
    desenharSessao();
    desenharAchados();
  }
  // Uma busca só: os meus primeiro (MEU), depois o catálogo (NÃO É MEU); o link ou o número do
  // Discogs também serve. Sem nada digitado: os recentes e o resto da coleção.
  function achadosDaSessao(termoCru) {
    var meus = dados.colecao_discos || [];
    var numero = termoCru.match(/release\/(\d+)/) || termoCru.trim().match(/^(\d{4,})$/);
    if (numero) {
      var d = parseInt(numero[1], 10);
      return [discoPorId(d, { a: "", t: "Disco " + d + " do Discogs" })];
    }
    var termo = O.chave(termoCru);
    if (!termo) {
      var vistos = {};
      var lista = recentes().map(function (r) { vistos[r.d] = true; return discoPorId(r.d, r); });
      return lista.concat(meus.filter(function (c) { return !vistos[c.d]; })).slice(0, 12);
    }
    // O ano também vale na busca ("roberto carlos 1995"): discos de mesmo nome se separam por ele.
    var palavras = termo.split(" ");
    var bate = function (a, t, ano) {
      var palheiro = " " + O.chave(a + " " + t + " " + (ano || ""));
      return palavras.every(function (p) { return palheiro.indexOf(p) >= 0; });
    };
    var achados = meus.filter(function (c) { return bate(c.a, c.t, c.ano); });
    // Um disco de fora só some se for a mesma edição de um meu ou o mesmo álbum do mesmo ano;
    // os vários "Roberto Carlos" (um por ano) aparecem cada um com o seu ano.
    var tenho = {};
    meus.forEach(function (c) { tenho[c.d] = true; tenho[c.k + "|" + (c.ano || "")] = true; });
    var vistosDeFora = {};
    indice.forEach(function (item) {
      var x = item.disco;
      if (achados.length >= 12 || !x.discogs || !bate(x.a, x.t, x.ano)) return;
      var k = O.chave(x.a, true) + "|" + O.chave(x.t) + "|" + (x.ano || "");
      if (tenho[x.discogs] || tenho[k] || vistosDeFora[k]) return;
      vistosDeFora[k] = true;
      achados.push(discoPorId(x.discogs));
    });
    return achados;
  }
  function desenharAchados() {
    var lista = $("sessao-achados");
    lista.innerHTML = "";
    if (!dados) return;
    achadosDaSessao($("sessao-busca").value).forEach(function (disco) {
      var li = texto("li");
      var botao = texto("button");
      botao.type = "button";
      var linha = texto("span", null, "titulo");
      linha.appendChild(texto("span", disco.fora ? "Não é meu" : "Meu", disco.fora ? "selo-fora" : "selo-alvo"));
      linha.appendChild(document.createTextNode((disco.a ? disco.a + " – " : "") + disco.t));
      botao.appendChild(linha);
      if (disco.ano) botao.appendChild(texto("span", String(disco.ano), "tecnico"));
      botao.setAttribute("aria-label", "Pôr na sessão: " + (disco.a ? disco.a + " – " : "") + disco.t);
      botao.addEventListener("click", function () {
        var s = sessao();
        s.itens.push(itemDaSessao(disco, ""));
        lembrar(disco);
        $("sessao-busca").value = "";
        guardarSessao(s);
        desenharAchados();
      });
      li.appendChild(botao);
      lista.appendChild(li);
    });
  }
  $("sessao-busca").addEventListener("input", desenharAchados);
  document.querySelectorAll('input[name="sessao-quando"]').forEach(function (el) {
    el.addEventListener("change", function () {
      var s = sessao();
      s.dia = diaDe(radio("sessao-quando"));
      guardarSessao(s);
    });
  });
  $("sessao-hora").addEventListener("input", function () {
    var s = sessao();
    s.hora = $("sessao-hora").value;
    guardarSessao(s);
  });
  $("sessao-enviar").addEventListener("click", function () {
    var s = sessao();
    if (minutosDe(s.hora) === null) return;
    var itens = s.itens.map(function (i) { return { disco: discoPorId(i.d, i), lado: i.lado }; })
      .filter(function (i) { return i.disco; });
    if (!itens.length) return;
    window.open(urlOuvi(s.dia, s.hora, itens), "_blank", "noopener");
  });
  // Alvos de fora (orfeu-alvos): ids do Discogs por grupo; o disco e o preço vêm do catálogo.
  var alvoIds = {};
  var discoPorDiscogs = {};
  function prepararAlvos() {
    var a = dados.alvos || {};
    dados.discos.forEach(function (d) { if (d.discogs) discoPorDiscogs[d.discogs] = d; });
    var todos = [].concat(a.amo || [], a.surpresa || [], a.sonho || []);
    (dados.desejos || []).forEach(function (w) { w.ed.forEach(function (e) { todos.push(e.discogs); }); });
    (dados.alvos_curados || []).forEach(function (c) {
      c.itens.forEach(function (w) { w.ed.forEach(function (e) { todos.push(e.discogs); }); });
    });
    Object.keys(a.genero || {}).forEach(function (g) { todos = todos.concat(a.genero[g]); });
    todos.forEach(function (id) { alvoIds[id] = true; });
    var sel = $("alvos-genero");
    sel.innerHTML = "";
    Object.keys(a.genero || {}).forEach(function (g) {
      var op = texto("option", g); op.value = g; sel.appendChild(op);
    });
    // As listas curadas (como os 100 dos anos 80) entram no fim do seletor de gênero.
    (dados.alvos_curados || []).forEach(function (c) {
      var op = texto("option", c.nome.replace(/^os /, "") + " · " + c.curta);
      op.value = "curada:" + c.alvo;
      sel.appendChild(op);
    });
    document.querySelectorAll('input[name="alvos-grupo"]').forEach(function (r) {
      r.addEventListener("change", desenharAlvos);
    });
    sel.addEventListener("change", desenharAlvos);
    desenharAlvos();
  }
  var SOBRE_ALVOS = {
    desejos: "Minha lista e, depois dela, os álbuns que eu amo escolhidos pelo Orfeu (os acima de R$ 150 dizem \"de olho\": esperar a cópia certa pelo preço certo). Toque na capa para vê-la grande; na edição, para abrir o disco.",
    surpresa: "Escolha do Orfeu: discos que eu não ouvi, bem avaliados no Discogs, um por artista.",
    genero: "Escolha do Orfeu: os mais baratos do gênero, até dois por artista.",
    anos80: "Os 100 melhores discos dos anos 80 (Rolling Stone, 1989) que saíram em LP no Brasil na época, na ordem da lista."
  };
  function desenharAlvos() {
    var a = dados.alvos || {};
    var grupo = document.querySelector('input[name="alvos-grupo"]:checked').value;
    var genero = grupo === "genero";
    $("alvos-genero").hidden = !genero;
    $("alvos-genero-rotulo").hidden = !genero;
    var escolhido = $("alvos-genero").value || "";
    var nomeCurada = genero && escolhido.indexOf("curada:") === 0 ? escolhido.slice(7) : "";
    var ids = genero ? (nomeCurada ? [] : (a.genero || {})[escolhido] || []) : a[grupo] || [];
    var lista = $("alvos-lista");
    lista.innerHTML = "";
    $("plano-privado").hidden = grupo !== "plano";
    if (grupo === "plano") {
      $("alvos-sobre").textContent = desenharAbaPlano(lista);
      return;
    }
    var n = 0;
    var curada = (dados.alvos_curados || []).filter(function (c) { return c.alvo === nomeCurada; })[0];
    if (grupo === "desejos" || curada) {
      (curada ? curada.itens : dados.desejos || []).forEach(function (w) {
        if (base.posse(w.ka, w.kt, null, []).tenho) return;
        lista.appendChild(itemDesejo(w));
        n++;
      });
    }
    ids.forEach(function (id) {
      var d = discoPorDiscogs[id];
      if (!d || base.posse(d.ka, d.kt, d.discogs, d.pr).tenho) return;
      lista.appendChild(itemDisco(d, true));
      n++;
    });
    $("alvos-sobre").textContent = (curada ? SOBRE_ALVOS[curada.alvo] || "" : SOBRE_ALVOS[grupo]) + " " + n + (n === 1 ? " disco." : " discos.") +
      (a.gerado_em && !curada && grupo !== "desejos" ? " Lista de " + a.gerado_em.split("-").reverse().join(".") + "." : "");
  }

  // Um desejo: a capa (toque abre a grande) e cada prensagem brasileira, que abre o disco.
  function itemDesejo(w) {
    var li = texto("li", null, "desejo");
    var principal = w.ed[0] || {};
    var capa = texto("a", null, "desejo-capa");
    if (principal.capa_g) {
      capa.href = principal.capa_g;
      capa.target = "_blank";
      capa.rel = "noopener";
    }
    capa.setAttribute("aria-label", "Capa de " + w.t + ", em tamanho grande");
    if (principal.capa) {
      var img = texto("img");
      img.src = principal.capa;
      img.alt = "";
      img.loading = "lazy";
      capa.appendChild(img);
    }
    li.appendChild(capa);
    var corpo = texto("div");
    corpo.appendChild(texto("span", w.t, "titulo"));
    corpo.appendChild(texto("span", w.a + (w.ano ? " · " + w.ano : "") + (w.nota ? " · " + w.nota : ""), "artista"));
    var eds = texto("ul", null, "desejo-edicoes");
    w.ed.forEach(function (e) {
      var item = texto("li");
      var botao = texto("button");
      botao.type = "button";
      var detalhe = [e.ano, e.selo, e.catno].filter(Boolean).join(" · ");
      detalhe += e.ref ? " · a partir de " + O.reais(e.ref) + " (" + e.nv + " à venda)" : " · nenhum à venda";
      detalhe += textoCopiaBoa(e.discogs);
      botao.appendChild(texto("span", detalhe, "tecnico"));
      botao.addEventListener("click", function () {
        var d = discoPorDiscogs[e.discogs] || {
          a: w.a, t: w.t, ka: w.ka, kt: w.kt, ano: e.ano, selo: e.selo, catno: e.catno,
          ref: e.ref, nv: e.nv, tem: e.tem, discogs: e.discogs, origem: "desejo"
        };
        if (location.hash) { history.pushState(null, "", location.pathname + location.search); mostrarAba(); }
        abrir(d);
      });
      item.appendChild(botao);
      eds.appendChild(item);
    });
    corpo.appendChild(eds);
    li.appendChild(corpo);
    return li;
  }

  // Abas: "#ouvi" mostra a sessão de escuta, "#alvos" os alvos de fora; sem nada, o garimpo.
  // Tocar em ORFEU recarrega sem o "#" e volta ao garimpo.
  function mostrarAba() {
    var aba = { "#ouvi": "ouvi", "#alvos": "alvos", "#mais": "mais" }[location.hash] || "garimpo";
    document.body.classList.toggle("na-ouvi", aba === "ouvi");
    document.body.classList.toggle("na-alvos", aba === "alvos");
    document.body.classList.toggle("na-mais", aba === "mais");
    ["garimpo", "alvos", "ouvi", "mais"].forEach(function (nome) {
      if (nome === aba) $("aba-" + nome).setAttribute("aria-current", "page");
      else $("aba-" + nome).removeAttribute("aria-current");
    });
    window.scrollTo(0, 0);
  }
  $("aba-garimpo").addEventListener("click", function (e) {
    e.preventDefault();
    if (location.hash) history.pushState(null, "", location.pathname + location.search);
    mostrarAba();
  });
  window.addEventListener("hashchange", mostrarAba);
  window.addEventListener("popstate", mostrarAba);
  mostrarAba();

  $("sessao-limpar").addEventListener("click", function () {
    guardarSessao({ dia: diaDe("hoje"), hora: "", itens: [] });
  });

  $("comprei").addEventListener("click", function () {
    if (!ultimo) return;
    var url = urlCadastro(ultimo);
    var lista = compras();
    lista.unshift({
      quando: new Date().toLocaleDateString("pt-BR"),
      rotulo: ultimo.disco.artista + " – " + ultimo.disco.titulo + " · " + O.reais(ultimo.etiqueta),
      url: url,
    });
    guardarCompras(lista);
    lembrarDaCompra(ultimo);
    window.open(url, "_blank", "noopener");
  });
  desenharCompras();

  var espera = null;
  q.addEventListener("input", function () {
    clearTimeout(espera);
    espera = setTimeout(buscar, 120);
  });
  ["preco", "ref", "m-artista", "m-titulo"].forEach(function (id) {
    $(id).addEventListener("input", avaliar);
  });
  ["m-artista", "m-titulo"].forEach(function (id) {
    $(id).addEventListener("input", desenharConferir);
  });
  ["estado", "pix", "promo"].forEach(function (id) {
    $(id).addEventListener("change", avaliar);
  });
  $("voltar").addEventListener("click", function () {
    atual = null;
    $("avaliacao").hidden = true;
    $("busca").hidden = false;
    mostrarSurpresas();
    q.focus();
    q.select();
  });
  var campoToken = $("token-discogs");
  campoToken.value = token();
  campoToken.addEventListener("change", function () {
    guardado("discogs_token", campoToken.value.trim());
    if (q.value) buscar();
  });
  var orcamento = $("orcamento");
  orcamento.value = guardado("orcamento") || "";
  orcamento.addEventListener("input", function () {
    guardado("orcamento", orcamento.value);
    avaliar();
  });

  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    // Versão nova instalada: recarrega uma vez para a página nova aparecer já, sem fechar o app.
    var tinhaControle = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener("controllerchange", function () {
      if (tinhaControle && !window.__recarregou) { window.__recarregou = true; location.reload(); }
    });
    navigator.serviceWorker.register("sw.js").then(function (reg) { reg.update(); })
      .catch(function () { /* sem offline */ });
  }
  carregar();
})();
