/*
 * Orfeu: consulta ao vivo ao Discogs, com sinal, para o disco que não está na base offline.
 *
 * O token do Discogs fica só no aparelho (colado em "Ajustes"); a página chama a API direto (o
 * Discogs aceita chamadas do navegador). Três consultas por disco: a busca, a ficha (faixas,
 * nota) e o preço (anúncio mais barato em reais). O disco vira o mesmo formato do catálogo
 * (`dados.json`), então as razões e o veredito são os mesmos do offline.
 *
 * Funciona no navegador (window.OrfeuAoVivo) e no Node (require), para os testes.
 */
(function (raiz) {
  "use strict";

  var API = "https://api.discogs.com";

  // "Roberto Carlos (2)" e "Erasmo Carlos*" → os nomes de verdade (como `nome_limpo` no Python).
  function nomeLimpo(nome) {
    return String(nome || "").replace(/\s*\(\d+\)$/, "").replace(/\*+$/, "").trim();
  }

  // "Dennis Yost" + "And" + "The Classics IV" (como `creditos` no Python).
  function creditos(artistas) {
    var texto = "";
    (artistas || []).forEach(function (a) {
      var juncao = String(a.join || "").trim();
      texto += nomeLimpo(a.name) + (juncao === "," ? ", " : " " + juncao + " ");
    });
    return texto.split(/\s+/).filter(Boolean).join(" ");
  }

  // "Caetano Veloso & A Outra Banda Da Terra" é do Caetano: o artista principal, se o mapa o
  // conhece (as mesmas junções de `artista_principal` no Python).
  var JUNCOES = [" & ", " e ", " and ", " com ", " y ", ", ", " / ", " + ", " feat", " with "];
  function principal(artista, conhecido, chave) {
    if (!conhecido || conhecido(chave(artista, true))) return artista;
    var minusculo = artista.toLowerCase();
    var corte = -1;
    JUNCOES.forEach(function (j) {
      var i = minusculo.indexOf(j);
      if (i > 0 && (corte < 0 || i < corte)) corte = i;
    });
    var antes = corte > 0 ? artista.slice(0, corte) : "";
    return antes && conhecido(chave(antes, true)) ? antes : artista;
  }

  // Um resultado da busca ("Artista - Título") para a lista de escolha.
  function doBusca(r) {
    var titulo = String(r.title || "");
    var i = titulo.indexOf(" - ");
    var comunidade = r.community || {};
    return {
      discogs: r.id,
      a: i >= 0 ? nomeLimpo(titulo.slice(0, i)) : "",
      t: i >= 0 ? titulo.slice(i + 3) : titulo,
      ano: parseInt(r.year, 10) || 0,
      pais: r.country || "",
      selo: nomeLimpo((r.label || [])[0] || ""),
      catno: r.catno || "",
      formato: (r.format || []).join(", "),
      tem: comunidade.have || 0,
      quer: comunidade.want || 0,
    };
  }

  // Edição brasileira primeiro (é a que está no sebo), depois a mais comum.
  function ordenar(lista) {
    return lista.slice().sort(function (x, y) {
      var bx = x.pais === "Brazil" ? 0 : 1, by = y.pais === "Brazil" ? 0 : 1;
      return bx - by || y.tem - x.tem;
    });
  }

  // Ficha + preço → disco no formato do catálogo. `conhecido(ka)`: o artista está no mapa.
  function disco(ficha, preco, hoje, chave, conhecido) {
    var comunidade = ficha.community || {};
    var nota = comunidade.rating || {};
    var artista = creditos(ficha.artists);
    var titulo = String(ficha.title || "");
    var selo = (ficha.labels || [])[0] || {};
    var menor = (preco && preco.lowest_price) || {};
    var faixas = (ficha.tracklist || [])
      .filter(function (f) { return (f.type_ || "track") === "track"; })
      .map(function (f) { return f.title; });
    var d = {
      a: artista,
      t: titulo,
      ka: chave(principal(artista, conhecido, chave), true),
      kt: chave(titulo),
      ano: ficha.year || 0,
      pais: ficha.country || "",
      selo: nomeLimpo(selo.name || ""),
      catno: selo.catno || "",
      tem: comunidade.have || 0,
      quer: comunidade.want || 0,
      discogs: ficha.id,
      origem: "ao vivo",
      fx: faixas,
    };
    if (menor.value && (menor.currency || "BRL") === "BRL") {
      d.ref = Math.round(menor.value * 100) / 100;
      d.nv = (preco && preco.num_for_sale) || 0;
      d.ref_data = hoje;
    }
    if (nota.count) {
      d.nota = nota.average;
      d.vt = nota.count;
    }
    var formatos = [];
    (ficha.formats || []).forEach(function (f) { formatos = formatos.concat(f.descriptions || []); });
    if (formatos.indexOf("Unofficial Release") >= 0) d.nao_oficial = true;
    return d;
  }

  // Erros em português, sem o token.
  function erro(status) {
    if (status === 401 || status === 403) return "o Discogs recusou o token (confira em Ajustes)";
    if (status === 404) return "o Discogs não achou este disco";
    if (status === 429) return "muitas consultas seguidas: espere um minuto";
    return "o Discogs não respondeu (" + status + ")";
  }

  function Cliente(token, buscar) {
    this.token = token;
    this.buscar = buscar || (typeof fetch !== "undefined" ? fetch.bind(raiz) : null);
  }

  Cliente.prototype.json = function (caminho, params) {
    var url = API + caminho;
    var qs = Object.keys(params || {})
      .map(function (k) { return k + "=" + encodeURIComponent(params[k]); })
      .join("&");
    if (qs) url += "?" + qs;
    return this.buscar(url, { headers: { Authorization: "Discogs token=" + this.token } })
      .catch(function () { throw new Error("sem sinal: a consulta ao vivo precisa de internet"); })
      .then(function (r) {
        if (!r.ok) throw new Error(erro(r.status));
        return r.json();
      });
  };

  // Busca por texto livre, só vinil; até `quantos` edições, as brasileiras primeiro.
  Cliente.prototype.procurar = function (texto, quantos) {
    return this.json("/database/search", {
      q: texto, type: "release", format: "Vinyl", per_page: quantos || 25,
    }).then(function (d) { return ordenar((d.results || []).map(doBusca)); });
  };

  Cliente.prototype.disco = function (id, hoje, chave, conhecido) {
    var self = this;
    return Promise.all([
      self.json("/releases/" + id),
      // Sem preço (nenhum anúncio, falha): o disco vem do mesmo jeito, sem referência.
      self.json("/marketplace/stats/" + id, { curr_abbr: "BRL" }).catch(function () { return null; }),
    ]).then(function (r) { return disco(r[0], r[1], hoje, chave, conhecido); });
  };

  var api = {
    nomeLimpo: nomeLimpo,
    creditos: creditos,
    principal: principal,
    doBusca: doBusca,
    ordenar: ordenar,
    disco: disco,
    Cliente: Cliente,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else raiz.OrfeuAoVivo = api;
})(this);
