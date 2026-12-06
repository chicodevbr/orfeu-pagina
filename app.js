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

  function carregar() {
    fetch("dados.json")
      .then(function (r) { return r.json(); })
      .then(function (d) {
        dados = d;
        base = new O.Base(d);
        indice = d.discos.map(function (disco) {
          var palheiro = [disco.a, disco.t, disco.selo || "", disco.catno || ""].join(" ");
          return { disco: disco, palheiro: " " + O.chave(palheiro) + " " + (disco.catno || "").replace(/\D/g, "") };
        });
        $("estado-dados").textContent =
          d.discos.length.toLocaleString("pt-BR") + " DISCOS · " + d.gerado_em.split("-").reverse().join(".");
        prepararSurpresas();
        if (q.value) buscar();
      })
      .catch(function () {
        $("estado-dados").textContent = "SEM DADOS: ABRA UMA VEZ COM SINAL";
      });
  }

  function buscar() {
    resultados.innerHTML = "";
    mostrarSurpresas();
    var termo = O.chave(q.value);
    if (!termo || !dados) return;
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

  function falhaAoVivo(e) {
    aviso("Consulta ao vivo: " + e.message + ".");
    resultados.appendChild(itemNaoAchei());
  }

  // Uma linha da lista de discos (busca, todas as surpresas): abre a ficha.
  function itemDisco(d) {
    var li = texto("li");
    var botao = texto("button");
    botao.type = "button";
    botao.appendChild(texto("span", d.a + " – " + d.t, "titulo"));
    var detalhe = [d.ano, d.selo, d.catno].filter(Boolean).join(" · ");
    if (d.ref && !O.pisoSuspeito(d.ref, d.nv, dados.config)) detalhe += " · a partir de " + O.reais(d.ref);
    if (d.sp) detalhe += " · surpresa";
    var posse = base.posse(d.ka, d.kt, d.discogs, d.pr);
    if (posse.tenho) detalhe += " · já tenho";
    else if (posse.homonimo) detalhe += " · tenho outro com este nome (" + posse.homonimo + ")";
    botao.appendChild(texto("span", detalhe, "tecnico"));
    botao.addEventListener("click", function () { abrir(d); });
    li.appendChild(botao);
    return li;
  }

  // "Procure hoje": três surpresas sorteadas (discos bons, baratos e pouco procurados da minha
  // órbita que eu ainda não ouvi), outras três a cada toque; e a lista de todas, pelo preço.
  var surpresas = [];
  var sorteadas = [];

  function nota(d) {
    return "Nota " + String(d.nota.toFixed(1)).replace(".", ",") + " · " + d.vt + " votos no Discogs";
  }

  function cartaoSurpresa(d) {
    var botao = texto("button", null, "cartao cartao-botao");
    botao.type = "button";
    var lombada = texto("span", [d.selo, d.catno].filter(Boolean).join(" · ") || "ORFEU", "lombada");
    lombada.setAttribute("aria-hidden", "true");
    var corpo = texto("span", null, "cartao-corpo");
    corpo.appendChild(texto("span", d.t, "surpresa-titulo"));
    corpo.appendChild(texto("span", d.a + (d.ano ? " · " + d.ano : ""), "artista"));
    var preco = texto("span", null, "surpresa-preco");
    preco.appendChild(texto("strong", O.reais(d.ref)));
    var quantos = texto("span", null, "tecnico");
    quantos.appendChild(texto("span", "a partir de"));
    quantos.appendChild(texto("span", d.nv + " à venda"));
    preco.appendChild(quantos);
    corpo.appendChild(preco);
    corpo.appendChild(texto("span", nota(d), "tecnico"));
    corpo.appendChild(texto("span", d.sp, "surpresa-razao"));
    botao.appendChild(lombada);
    botao.appendChild(corpo);
    botao.addEventListener("click", function () { abrir(d); });
    return botao;
  }

  function sortear() {
    // Sem repetir as que estão na tela, enquanto houver outras.
    var fora = surpresas.filter(function (d) { return sorteadas.indexOf(d) < 0; });
    var urna = fora.length >= 3 ? fora : surpresas.slice();
    sorteadas = [];
    while (sorteadas.length < 3 && urna.length) {
      sorteadas.push(urna.splice(Math.floor(Math.random() * urna.length), 1)[0]);
    }
    var lugar = $("sorteadas");
    lugar.innerHTML = "";
    sorteadas.forEach(function (d) { lugar.appendChild(cartaoSurpresa(d)); });
  }

  function prepararSurpresas() {
    surpresas = dados.discos.filter(function (d) {
      return d.sp && d.ref && !base.posse(d.ka, d.kt, d.discogs, d.pr).tenho;
    });
    mostrarSurpresas();
    if (!surpresas.length) return;
    $("surpresas-sobre").textContent = "3 sorteadas entre " + surpresas.length +
      " surpresas: bons, baratos e pouco procurados";
    $("ver-surpresas").textContent = "Ver as " + surpresas.length + " →";
    var todas = $("todas-surpresas");
    todas.innerHTML = "";
    surpresas.slice().sort(function (a, b) { return a.ref - b.ref || b.nota - a.nota; })
      .forEach(function (d) { todas.appendChild(itemDisco(d)); });
    sortear();
  }

  // Some enquanto se busca ou avalia um disco: a busca sobe para o topo.
  function mostrarSurpresas() {
    $("surpresas").hidden = !surpresas.length || !!q.value.trim() || !$("avaliacao").hidden;
  }

  $("sortear").addEventListener("click", sortear);
  $("ver-surpresas").addEventListener("click", function () {
    var todas = $("todas-surpresas");
    todas.hidden = !todas.hidden;
    this.setAttribute("aria-expanded", String(!todas.hidden));
    this.textContent = todas.hidden ? "Ver as " + surpresas.length + " →" : "Esconder a lista";
  });

  function abrir(disco) {
    atual = disco || { manual: true };
    $("busca").hidden = true;
    $("surpresas").hidden = true;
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
    $("promo").checked = false;
    $("estado").value = "VG+";
    desenharConferir();
    desenharAntes();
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
    if (!atual || !base) return;
    var etiqueta = numero("preco");
    if (etiqueta === null) {
      saida.appendChild(texto("p", "Digite o preço da etiqueta.", "vazio"));
      // Já mostra por que o disco interessa (ou não), antes do preço.
      var previa = atual.manual
        ? { artista: $("m-artista").value, titulo: $("m-titulo").value, preco: 0 }
        : Object.assign({ artista: atual.a, titulo: atual.t, preco: 0 }, atual);
      if (previa.artista || previa.titulo) desenharRazoes(saida, O.avaliar(previa, base, dados.config).razoes);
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
      var enviar = texto("a", "Cadastrar");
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
    navigator.serviceWorker.register("sw.js").catch(function () { /* sem offline */ });
  }
  carregar();
})();
